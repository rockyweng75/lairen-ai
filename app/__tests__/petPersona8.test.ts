import { PET_PERSONAS, PET_PERSONA_FAVORITES } from '@home/shared';
import { personaFavLines, stageHtml } from '../src/modules/pet/components/stage';
import { PET_STAGE_HTML } from '../src/modules/pet/components/stageHtml';

describe('八種個性：舞台的動作細節與喜愛的項目', () => {
  it('每種個性的最愛配件、擺設都有台詞（含名稱）', () => {
    for (const [p] of PET_PERSONAS) {
      const l = personaFavLines(p);
      expect(Object.keys(l.acc)).toEqual([...PET_PERSONA_FAVORITES[p].acc]);
      expect(Object.keys(l.props)).toEqual([...PET_PERSONA_FAVORITES[p].props]);
      for (const v of [...Object.values(l.acc), ...Object.values(l.props)]) expect(v).not.toMatch(/[a-z]{3,}/);
    }
    expect(personaFavLines('greedy').acc.pudding).toContain('布丁帽');
  });
  it('舞台引擎讀得到個性動作與最愛，並內含第二批配件畫法', () => {
    expect(PET_STAGE_HTML).toContain('personaMotions');
    expect(PET_STAGE_HTML).toContain('personaFav');
    expect(PET_STAGE_HTML).toContain('petAccFrontSvg');
    const html = stageHtml({ petId: 'm-1', parts: { habit: 'cat' } } as never);
    expect(html).toContain('"personaMotions":[[');
    expect(html).toContain('"personaFav":{"acc":{');
  });
});
