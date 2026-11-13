import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { promises as fs } from 'fs';
import * as path from 'path';
import { Problem } from '../common/problem';

export const STORAGE_DIR = process.env.STORAGE_DIR ?? path.join(process.cwd(), 'storage');
const URL_TTL = '1h';

/**
 * 私有檔案儲存（開發版：本機資料夾）。正式環境換成物件儲存（S3／R2）並改用其簽章 URL。
 * 檔案只能透過短期簽章 URL 讀取，簽章綁定家庭，僅家庭成員可取得。
 */
@Injectable()
export class FilesService {
  constructor(private readonly jwt: JwtService) {}

  async save(householdId: string, key: string, data: Buffer) {
    const file = path.join(STORAGE_DIR, householdId, key);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, data);
    return `${householdId}/${key}`;
  }

  signedUrl(storageKey: string, baseUrl = ''): string {
    const token = this.jwt.sign({ typ: 'file', key: storageKey }, { expiresIn: URL_TTL });
    return `${baseUrl}/files/${encodeURIComponent(storageKey)}?token=${token}`;
  }

  async read(storageKey: string, token: string): Promise<Buffer> {
    try {
      const p = this.jwt.verify<{ typ: string; key: string }>(token);
      if (p.typ !== 'file' || p.key !== storageKey) throw new Error('mismatch');
    } catch {
      throw new Problem(403, '連結已失效，請重新整理');
    }
    const file = path.normalize(path.join(STORAGE_DIR, storageKey));
    if (!file.startsWith(path.normalize(STORAGE_DIR))) throw new Problem(403, '連結已失效，請重新整理');
    try {
      return await fs.readFile(file);
    } catch {
      throw new Problem(404, '找不到檔案');
    }
  }
}
