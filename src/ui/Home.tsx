import { useMemo, useState } from 'react';
import { assess, hostOf, rotationQueue, type Risk } from '../vault/risk';
import { PASSKEY_DOMAINS } from '../vault/passkey-sites';
import { timesPwned } from '../vault/pwned';
import type { Entry } from '../vault/types';
import { ErrorBox, Light, Screen } from './kit';

export function Home(props: {
  entries: Entry[];
  breached: Set<string>;
  onBreached: (ids: Set<string>) => void;
  onAdd: () => void;
  onEdit: (e: Entry) => void;
  onRotate: (queue: Entry[], reasons: Map<string, string[]>) => void;
  onLock: () => void;
  onExport: () => void;
  onKeys: () => void;
  onPasskeys: () => void;
  onShare: () => void;
  onSendDevice: () => void;
}) {
  const risks = useMemo(
    () => assess(props.entries, { breached: props.breached, passkeyDomains: PASSKEY_DOMAINS }),
    [props.entries, props.breached],
  );
  const queue = useMemo(() => rotationQueue(props.entries, risks), [props.entries, risks]);
  const count = (c: Risk['light']) => [...risks.values()].filter((r) => r.light === c).length;
  const [checking, setChecking] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const sorted = [...props.entries].sort((a, b) => (risks.get(b.id)?.score ?? 0) - (risks.get(a.id)?.score ?? 0));

  return (
    <Screen
      title="Mis cuentas"
      help={
        <>
          <p>Cada cuenta tiene un color. Rojo: hay que cambiar la clave pronto. Amarillo: conviene cambiarla. Verde: está bien.</p>
          <p>"Cambiar las claves" te lleva de a una cuenta por vez, empezando por la más urgente.</p>
        </>
      }
    >
      <div className="summary" aria-label="Resumen">
        <div className="tile tile-red">
          <span className="num">{count('red')}</span> cambiar ya
        </div>
        <div className="tile tile-yellow">
          <span className="num">{count('yellow')}</span> conviene
        </div>
        <div className="tile tile-green">
          <span className="num">{count('green')}</span> bien
        </div>
      </div>

      {queue.length > 0 ? (
        <button className="primary" onClick={() => props.onRotate(queue, new Map([...risks].map(([id, r]) => [id, r.reasons])))}>
          Cambiar las claves ({queue.length})
        </button>
      ) : (
        props.entries.length > 0 && <p className="ok-banner">Todo en verde. No hay nada para cambiar.</p>
      )}
      <button className="secondary" onClick={props.onAdd}>
        Agregar una cuenta
      </button>

      <ul className="entries">
        {sorted.map((e) => {
          const r = risks.get(e.id)!;
          return (
            <li key={e.id}>
              <button className="entry" onClick={() => props.onEdit(e)}>
                <span className="entry-title">{e.title}</span>
                <span className="entry-sub">{e.username || hostOf(e.url)}</span>
                <Light color={r.light} />
                {r.reasons.length > 0 && <span className="entry-reasons">{r.reasons.join(' · ')}</span>}
              </button>
            </li>
          );
        })}
      </ul>
      {props.entries.length === 0 && <p className="muted">Todavía no hay cuentas. Empezá por las que más usás.</p>}

      <details className="more">
        <summary>Más opciones</summary>
        <button className="secondary" onClick={props.onKeys}>
          Llaves de seguridad y formas de abrir
        </button>
        <button className="secondary" onClick={props.onPasskeys}>
          Pasar cuentas a passkeys
        </button>
        <button className="secondary" onClick={props.onShare}>
          Compartir con alguien de confianza
        </button>
        <button className="secondary" onClick={props.onSendDevice}>
          Pasar a otro dispositivo
        </button>
        <button
          className="secondary"
          disabled={checking !== null || props.entries.length === 0}
          onClick={async () => {
            setError(null);
            const found = new Set<string>();
            try {
              for (const [i, e] of props.entries.entries()) {
                setChecking(`Revisando ${i + 1} de ${props.entries.length}…`);
                if (e.password && (await timesPwned(e.password)) > 0) found.add(e.id);
              }
              props.onBreached(found);
            } catch (err) {
              setError(err instanceof Error ? err.message : String(err));
            } finally {
              setChecking(null);
            }
          }}
        >
          {checking ?? 'Revisar si mis claves se filtraron'}
        </button>
        <p className="hint">
          Se envían solo 5 caracteres de una huella de cada clave a Have I Been Pwned. Ni la clave ni la huella completa salen del dispositivo.
        </p>
        <ErrorBox message={error} />
        <button className="secondary" onClick={props.onExport}>
          Descargar copia cifrada
        </button>
        <p className="hint">La copia está cifrada: se puede guardar en un pendrive o en Proton Drive sin riesgo.</p>
      </details>

      <button className="lock" onClick={props.onLock}>
        Cerrar la bóveda
      </button>
    </Screen>
  );
}
