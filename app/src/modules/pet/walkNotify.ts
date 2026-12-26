/** 網頁版沒有本機通知、也不支援背景散步 */
export async function showWalkNotice(_petName: string | null, _start: number): Promise<void> {}
export async function hideWalkNotice(): Promise<void> {}
export async function takeWalkHome(): Promise<boolean> { return false; }
export function onWalkHome(_cb: () => void): () => void { return () => {}; }
