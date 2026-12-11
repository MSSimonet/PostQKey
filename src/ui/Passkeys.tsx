import { hostOf } from '../vault/risk';
import { PASSKEY_SITES } from '../vault/passkey-sites';
import type { Entry } from '../vault/types';
import { Progress, Screen } from './kit';

/** Migración guiada a passkeys: solo las cuentas cuyo sitio las acepta, con el avance a la vista. */
export function Passkeys({ entries, onDone, onBack }: { entries: Entry[]; onDone: (id: string) => void; onBack: () => void }) {
  const eligible = entries.filter((e) => PASSKEY_SITES[hostOf(e.url)]);
  const migrated = eligible.filter((e) => e.usesPasskey).length;
  const pending = eligible.filter((e) => !e.usesPasskey);

  return (
    <Screen
      title="Pasar a passkeys"
      onBack={onBack}
      help={
        <>
          <p>Una passkey reemplaza la contraseña: entrás con la huella, el PIN del teléfono o tu llave de seguridad.</p>
          <p>Es más segura porque no se puede adivinar ni robar con un mail falso: solo funciona en el sitio verdadero.</p>
        </>
      }
    >
      {eligible.length === 0 ? (
        <p className="muted">Ninguna de tus cuentas guardadas está en la lista de sitios que aceptan passkeys todavía.</p>
      ) : (
        <>
          <Progress current={migrated} total={eligible.length} label={`${migrated} de ${eligible.length} cuentas ya sin contraseña`} />
          {pending.length === 0 && <p className="ok-banner">Todas las cuentas que lo permiten ya usan passkey.</p>}
          <ul className="entries">
            {pending.map((e) => (
              <li key={e.id} className="slot">
                <span>
                  <b>{e.title}</b>
                  <br />
                  <span className="hint">{hostOf(e.url)}</span>
                </span>
                <span className="slot-actions">
                  <a className="button secondary" href={PASSKEY_SITES[hostOf(e.url)]} target="_blank" rel="noopener noreferrer">
                    Crear passkey
                  </a>
                  <button className="primary" onClick={() => onDone(e.id)}>
                    Ya la creé
                  </button>
                </span>
              </li>
            ))}
          </ul>
          <p className="hint">La contraseña sigue guardada en la bóveda, por si el sitio te la pide alguna vez.</p>
        </>
      )}
    </Screen>
  );
}
