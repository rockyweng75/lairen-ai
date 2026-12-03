package expo.modules.deviceidentity

import android.content.pm.PackageManager
import android.os.Build
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyInfo
import android.security.keystore.KeyProperties
import android.security.keystore.StrongBoxUnavailableException
import android.util.Base64
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.math.BigInteger
import java.security.KeyFactory
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.PrivateKey
import java.security.Signature
import java.security.interfaces.ECPublicKey
import java.security.spec.ECGenParameterSpec
import java.security.spec.ECPoint
import java.security.spec.ECPublicKeySpec
import javax.crypto.KeyAgreement

/**
 * #59「最高」安全等級：裝置身分金鑰在 Android Keystore 安全晶片內產生與運算（StrongBox 優先，沒有就 TEE）。
 * - 兩把 P-256：<alias>.sign（ECDSA，同步請求與身分紀錄簽章）、<alias>.agree（ECDH，家庭金鑰與個人帳金鑰 v3 封裝）
 * - 私鑰不可匯出；JS 只拿到公鑰（未壓縮 65 bytes）、簽章（DER）與 ECDH 共享秘密（x 座標 32 bytes）
 * - 產生時帶 attestationChallenge，回傳 Key Attestation 憑證鏈（DER，葉 → 根），給家人裝置離線驗證
 * - 金鑰協商（PURPOSE_AGREE_KEY）需要 Android 12（API 31）以上；軟體金鑰庫（沒有 TEE）一律拒絕
 * - 不設 user-authentication-required：背景同步也要簽章；資料加密金鑰另外綁生物辨識（與「加強」相同）
 * 需實機驗證：StrongBox／TEE 手機、無硬體金鑰庫手機、憑證鏈內容。
 */
class ExpoDeviceIdentityModule : Module() {
  private val keyStore: KeyStore by lazy { KeyStore.getInstance("AndroidKeyStore").apply { load(null) } }
  private val pm: PackageManager get() = requireNotNull(appContext.reactContext).packageManager

  private fun b64(b: ByteArray): String = Base64.encodeToString(b, Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING)
  private fun unb64(s: String): ByteArray = Base64.decode(s, Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING)

  private fun fixed32(n: BigInteger): ByteArray {
    val raw = n.toByteArray()
    val out = ByteArray(32)
    val src = if (raw.size > 32) raw.copyOfRange(raw.size - 32, raw.size) else raw
    System.arraycopy(src, 0, out, 32 - src.size, src.size)
    return out
  }

  private fun uncompressed(pub: ECPublicKey): ByteArray = byteArrayOf(4) + fixed32(pub.w.affineX) + fixed32(pub.w.affineY)

  private fun publicOf(alias: String): ECPublicKey =
    (keyStore.getCertificate(alias) ?: throw CodedException("NO_KEY", "找不到身分金鑰", null)).publicKey as ECPublicKey

  private fun privateOf(alias: String): PrivateKey =
    keyStore.getKey(alias, null) as? PrivateKey ?: throw CodedException("NO_KEY", "找不到身分金鑰", null)

  private fun chainOf(alias: String): List<String> = keyStore.getCertificateChain(alias)?.map { b64(it.encoded) } ?: emptyList()

  /** 安全等級：1＝TEE、2＝StrongBox；0 或 -2（不明）＝軟體 */
  private fun securityLevel(alias: String): Int {
    val key = privateOf(alias)
    val info = KeyFactory.getInstance(key.algorithm, "AndroidKeyStore").getKeySpec(key, KeyInfo::class.java)
    return if (Build.VERSION.SDK_INT >= 31) info.securityLevel else if (@Suppress("DEPRECATION") info.isInsideSecureHardware) 1 else 0
  }

  private fun generate(alias: String, purposes: Int, challenge: ByteArray, strongBox: Boolean) {
    val b = KeyGenParameterSpec.Builder(alias, purposes)
      .setAlgorithmParameterSpec(ECGenParameterSpec("secp256r1"))
      .setAttestationChallenge(challenge)
    if (purposes and KeyProperties.PURPOSE_SIGN != 0) b.setDigests(KeyProperties.DIGEST_SHA256)
    if (strongBox) b.setIsStrongBoxBacked(true)
    KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC, "AndroidKeyStore").apply { initialize(b.build()) }.generateKeyPair()
  }

  override fun definition() = ModuleDefinition {
    Name("ExpoDeviceIdentity")

    /** 能不能用「最高」：Android 12 以上（ECDH 在金鑰庫內）且有硬體金鑰庫 */
    Function("support") {
      val api = Build.VERSION.SDK_INT
      val hw = api >= 31 && pm.hasSystemFeature(PackageManager.FEATURE_HARDWARE_KEYSTORE)
      val sb = api >= 28 && pm.hasSystemFeature(PackageManager.FEATURE_STRONGBOX_KEYSTORE)
      mapOf(
        "supported" to hw,
        "strongBox" to sb,
        "reason" to when {
          api < 31 -> "需要 Android 12 以上"
          !hw -> "這支手機沒有硬體金鑰庫"
          else -> null
        },
      )
    }

    /** 產生（或重新產生）兩把身分金鑰；challenge＝base64url。回傳公鑰、憑證鏈與是否 StrongBox */
    AsyncFunction("generate") { alias: String, challenge: String ->
      if (Build.VERSION.SDK_INT < 31) throw CodedException("UNSUPPORTED", "需要 Android 12 以上", null)
      val c = unb64(challenge)
      val signAlias = "$alias.sign"
      val agreeAlias = "$alias.agree"
      for (a in listOf(signAlias, agreeAlias)) if (keyStore.containsAlias(a)) keyStore.deleteEntry(a)
      var strongBox = pm.hasSystemFeature(PackageManager.FEATURE_STRONGBOX_KEYSTORE)
      try {
        generate(signAlias, KeyProperties.PURPOSE_SIGN or KeyProperties.PURPOSE_VERIFY, c, strongBox)
        generate(agreeAlias, KeyProperties.PURPOSE_AGREE_KEY, c, strongBox)
      } catch (e: StrongBoxUnavailableException) {
        // StrongBox 不支援這種金鑰（部分晶片沒有 ECDH）：兩把都改用 TEE
        strongBox = false
        for (a in listOf(signAlias, agreeAlias)) if (keyStore.containsAlias(a)) keyStore.deleteEntry(a)
        generate(signAlias, KeyProperties.PURPOSE_SIGN or KeyProperties.PURPOSE_VERIFY, c, false)
        generate(agreeAlias, KeyProperties.PURPOSE_AGREE_KEY, c, false)
      }
      val levels = listOf(securityLevel(signAlias), securityLevel(agreeAlias))
      if (levels.any { it < 1 }) {
        keyStore.deleteEntry(signAlias)
        keyStore.deleteEntry(agreeAlias)
        throw CodedException("SOFTWARE_ONLY", "這支手機的金鑰庫不在安全晶片內", null)
      }
      mapOf(
        "sign" to b64(uncompressed(publicOf(signAlias))),
        "agree" to b64(uncompressed(publicOf(agreeAlias))),
        "signChain" to chainOf(signAlias),
        "agreeChain" to chainOf(agreeAlias),
        "strongBox" to (strongBox && levels.all { it == 2 }),
      )
    }

    /** 有沒有這組金鑰（重設手機或清除資料後會不見） */
    Function("has") { alias: String -> keyStore.containsAlias("$alias.sign") && keyStore.containsAlias("$alias.agree") }

    /** ECDSA SHA256：data＝base64url；回傳 DER 簽章（base64url） */
    AsyncFunction("sign") { alias: String, data: String ->
      val s = Signature.getInstance("SHA256withECDSA")
      s.initSign(privateOf("$alias.sign"))
      s.update(unb64(data))
      b64(s.sign())
    }

    /** ECDH：peer＝對方 P-256 未壓縮公鑰（base64url）；回傳共享秘密 x 座標（base64url） */
    AsyncFunction("ecdh") { alias: String, peer: String ->
      val raw = unb64(peer)
      if (raw.size != 65 || raw[0] != 4.toByte()) throw CodedException("BAD_KEY", "公鑰格式錯誤", null)
      val params = publicOf("$alias.agree").params
      val point = ECPoint(BigInteger(1, raw.copyOfRange(1, 33)), BigInteger(1, raw.copyOfRange(33, 65)))
      val peerKey = KeyFactory.getInstance("EC").generatePublic(ECPublicKeySpec(point, params))
      val ka = KeyAgreement.getInstance("ECDH", "AndroidKeyStore")
      ka.init(privateOf("$alias.agree"))
      ka.doPhase(peerKey, true)
      b64(ka.generateSecret())
    }

    Function("remove") { alias: String ->
      for (a in listOf("$alias.sign", "$alias.agree")) if (keyStore.containsAlias(a)) keyStore.deleteEntry(a)
    }
  }
}
