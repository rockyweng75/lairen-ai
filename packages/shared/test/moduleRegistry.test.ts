import { describe, expect, it } from 'vitest';
import { checkModuleRegistry, CORE_ENTITIES, defineModule, entityModule, MODULE_KEYS, MODULE_REGISTRY } from '../src/modules';

describe('模組註冊表（issue 248）', () => {
  it('內建模組沒有重複的 key 或資料表，也不佔用核心資料表', () => {
    expect(checkModuleRegistry()).toEqual([]);
    expect(MODULE_REGISTRY.map((m) => m.key).sort()).toEqual([...MODULE_KEYS].sort());
  });
  it('資料表找得到擁有的模組；核心資料表沒有模組', () => {
    expect(entityModule('petCare')).toBe('pet');
    expect(entityModule('vehicleRecord')).toBe('vehicle');
    expect(entityModule('member')).toBeNull();
    expect(CORE_ENTITIES).toContain('module');
  });
  it('重複或佔用核心資料表會被找出來', () => {
    const a = defineModule({ key: 'pet', name: 'A', required: false, comingSoon: false, defaultEnabled: false, sortOrder: 0, icon: 'pet', entities: ['pet', 'member'] });
    const b = { ...a, name: 'B', entities: ['pet'] };
    const issues = checkModuleRegistry([a, b]);
    expect(issues).toContain('模組 pet 重複');
    expect(issues).toContain('pet 的資料表 member 是核心資料表');
    expect(issues).toContain('資料表 pet 同時屬於 pet 與 pet');
  });
});
