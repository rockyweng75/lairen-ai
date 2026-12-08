// 家庭與設定改為頁內分頁（家人｜同步｜模組｜其他）：點元素前先切到它所在的分頁。
// 只有在家庭與設定頁才有分頁列；不在該頁時等不到分頁列就直接略過。
async function hh(page, tab) {
  const t = page.getByTestId(`household-tab-${tab}`);
  try {
    await t.waitFor({ state: 'visible', timeout: 4000 });
    if ((await t.getAttribute('aria-selected')) !== 'true') await t.click();
  } catch {
    // 不在家庭與設定頁
  }
  return page;
}
module.exports = { hh };
