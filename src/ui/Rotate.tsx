import { useState } from 'react';
import { hostOf } from '../vault/risk';
import { PASSKEY_SITES } from '../vault/passkey-sites';
import type { Entry } from '../vault/types';
import { Field, Screen, copySecret, generatePassword } from './kit';

/** Página estándar de cambio de contraseña (RFC 8615 + W3C "change-password URL"). */
function changeUrl(e: Entry): string | null {
  const host = hostOf(e.url);
  return host ? `https://${host}/.well-known/change-password` : null;
}

export function Rotate(props: {
  queue: Entry[];
  reasons: Map<string, string[]>;
  onChanged: (id: string, password: string) => void;
  onPasskey: (id: string) => void;
  onExit: () => void;
}) {
  const [index, setIndex] = useState(0);
  const [fresh, setFresh] = useState(generatePassword);
  const [copied, setCopied] = useState(false);
  const [typed, setTyped] = useState('');
  const total = props.queue.length;
  const e = props.queue[index];

  const next = () => {
    setIndex((i) => i + 1);
    setFresh(generatePassword());
    setCopied(false);
    setTyped('');
  };

  if (!e) {
    return (
      <Screen title="¡Listo!" step={{ current: total, total, label: `${total} de ${total} listas` }} help={<p>Terminaste la ronda. Podés volver cuando quieras.</p>}>
        <p>Revisaste todas las cuentas de la lista. Las claves viejas quedan guardadas 30 días por si algún cambio no se completó.</p>
        <button className="primary" onClick={props.onExit}>
          Volver a mis cuentas
        </button>
      </Screen>
    );
  }

  const passkeyUrl = PASSKEY_SITES[hostOf(e.url)];
  const url = changeUrl(e);
  const step = { current: index, total, label: `${index} de ${total} listas` };
  const why = props.reasons.get(e.id) ?? [];
  const whyText = why.length > 0 && <p className="why">Por qué: {why.join(', ').toLowerCase()}.</p>;
  const secret = (
    <p className="secret" aria-label={`Clave nueva: ${fresh.split('').join(' ')}`}>
      {fresh.match(/.{1,4}/g)!.map((chunk, i) => (
        <span key={i}>{chunk}</span>
      ))}
    </p>
  );

  if (e.tier === 'manual') {
    return (
      <Screen title={`${e.title}: cuenta crítica`} step={step} onBack={props.onExit} help={<p>En las cuentas críticas la app no toca nada. Seguí los pasos con calma y, si dudás, pedí ayuda a alguien de confianza.</p>}>
        {whyText}
        <div className="warning" role="note">
          <p>
            <b>Esta cuenta la cambiás vos, con cuidado.</b> Puede ser tu banco, ARCA, cripto o tu correo principal.
          </p>
          <ol>
            <li>Entrá al sitio escribiendo la dirección vos mismo, nunca desde un enlace de un mail.</li>
            <li>Buscá "Seguridad" y luego "Cambiar contraseña".</li>
            <li>Usá la clave nueva de abajo y activá la verificación en dos pasos si no la tenés.</li>
          </ol>
        </div>
        {secret}
        <button className="secondary" onClick={() => copySecret(fresh).then(() => setCopied(true))}>
          {copied ? 'Copiada (se borra en 30 s)' : 'Copiar clave nueva'}
        </button>
        <Field label="Para confirmar, pegá o escribí la clave nueva" value={typed} onChange={setTyped} />
        <button className="primary" disabled={typed !== fresh} onClick={() => (props.onChanged(e.id, fresh), next())}>
          Ya la cambié en el sitio
        </button>
        <button className="link" onClick={next}>
          Ahora no, pasar a la siguiente
        </button>
      </Screen>
    );
  }

  return (
    <Screen
      title={`Cambiar la clave de ${e.title}`}
      step={step}
      onBack={props.onExit}
      help={<p>Tocá "Abrir el sitio", buscá donde dice cambiar contraseña, pegá la clave nueva y guardá. Después volvé acá y tocá "Listo".</p>}
    >
      {whyText}
      {passkeyUrl && (
        <div className="tip">
          <p>
            <b>Este sitio acepta passkey.</b> Es más seguro que una contraseña: entrás con la huella o con la llave, y no se puede robar con un mail falso.
          </p>
          <a className="button secondary" href={passkeyUrl} target="_blank" rel="noopener noreferrer">
            Crear passkey en {e.title}
          </a>
          <button className="primary" onClick={() => (props.onPasskey(e.id), next())}>
            Listo, ya creé la passkey
          </button>
          <p className="hint">O cambiá la contraseña igual:</p>
        </div>
      )}
      {secret}
      <button className="secondary" onClick={() => copySecret(fresh).then(() => setCopied(true))}>
        {copied ? 'Copiada (se borra en 30 s)' : '1. Copiar clave nueva'}
      </button>
      {url && (
        <a className="button secondary" href={url} target="_blank" rel="noopener noreferrer">
          2. Abrir el sitio
        </a>
      )}
      <button className="primary" disabled={!copied} onClick={() => (props.onChanged(e.id, fresh), next())}>
        {url ? '3. Listo, ya la cambié' : 'Listo, ya la cambié'}
      </button>
      <button className="link" onClick={next}>
        Ahora no, pasar a la siguiente
      </button>
    </Screen>
  );
}
