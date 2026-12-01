import { DEFAULT_PERSONA, type PersonaSettings } from '@home/shared';
import { useEffect, useState } from 'react';
import { loadPersona, onPersonaChange, updatePersona } from '../data/persona';
import { useSession } from '../data/session';

/** ＃113 目前成員的管家語氣設定（本機） */
export function usePersona(): [PersonaSettings, (p: PersonaSettings) => Promise<void>, boolean] {
  const { me } = useSession();
  const [p, setP] = useState<PersonaSettings>(DEFAULT_PERSONA);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    const load = () => void loadPersona(me?.id).then((v) => { setP(v); setLoaded(true); });
    load();
    return onPersonaChange(load);
  }, [me?.id]);
  return [p, (next) => updatePersona(me?.id, next), loaded];
}
