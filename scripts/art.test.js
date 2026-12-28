// 作品集檢查：每件作品資料完整、畫得出來、不寫死色碼，而且圖檔與 README 都有
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { GALLERY, README, WORKS, loadWorks, readmeWith, render, svgProblem, workProblems } = require('./art');

const works = loadWorks();

for (const w of works) {
  test(`作品 ${w.name}`, () => {
    assert.deepEqual(workProblems(w), []);
    const src = fs.readFileSync(path.join(WORKS, `${w.name}.js`), 'utf8');
    assert.doesNotMatch(src, /["'`:]#[0-9a-f]{3,8}\b|rgba?\(/i, '顏色要從 tokens 拿');
    assert.doesNotMatch(src, /Math\.random|Date\.now|new Date/, '每次畫出來要一樣');
    const svg = render(w);
    assert.equal(svg, render(w));
    assert.ok(fs.existsSync(path.join(GALLERY, `${w.name}.svg`)), '還沒有圖檔，執行 npm run art');
  });
}

test('gallery 沒有多餘的圖檔', () => {
  assert.deepEqual(fs.readdirSync(GALLERY).sort(), works.map((w) => `${w.name}.svg`).sort());
});
test('README 的作品表是最新的（執行 npm run art 更新）', () => {
  assert.equal(readmeWith(works), fs.readFileSync(README, 'utf8'));
});
test('svgProblem 抓得到破圖的寫法', () => {
  assert.equal(svgProblem('<svg><defs><g id="a"/></defs><use href="#a"/></svg>'), null);
  assert.match(svgProblem('<svg><path d="M0,0" x/></svg>'), /格式錯誤/);
  assert.match(svgProblem('<svg><path d="a" d="b"/></svg>'), /重複/);
  assert.match(svgProblem('<svg><g></svg>'), /成對/);
  assert.match(svgProblem('<svg><path fill="url(#x)"/></svg>'), /找不到 id/);
});
