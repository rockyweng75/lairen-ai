/** 去掉字串尾端連續的某個字元（取代 /x+$/ 正規式：那種寫法遇到很長、中間夾雜其他字元的輸入會變成平方時間，CodeQL js/polynomial-redos） */
export function trimTrailing(s: string, ch: string): string {
  let end = s.length;
  while (end > 0 && s[end - 1] === ch) end--;
  return end === s.length ? s : s.slice(0, end);
}
