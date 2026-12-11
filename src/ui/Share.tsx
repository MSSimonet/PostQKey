import { useState } from 'react';
import { fingerprintWords } from '../crypto/pq';
import { type ContactCard, type SharedEntry, contactCard, contactWords, createShare, openShare, parseContactCard } from '../vault/share';
import type { Entry } from '../vault/types';
import type { UnlockedVault } from '../vault/vault';
import { ErrorBox, Field, Screen, download } from './kit';

type Tab = 'menu' | 'card' | 'send' | 'receive';

async function readJson(input: HTMLInputElement): Promise<unknown> {
  const f = input.files?.[0];
  if (!f) throw new Error('Elegí un archivo.');
  return JSON.parse(await f.text());
}

export function Share(props: { vault: UnlockedVault; entries: Entry[]; onImport: (e: SharedEntry[], from: string) => Promise<void>; onBack: () => void }) {
  const [tab, setTab] = useState<Tab>('menu');
  const [name, setName] = useState(() => localStorage.getItem('postqkey:name') ?? '');
  const [error, setError] = useState<string | null>(null);
  const [recipient, setRecipient] = useState<ContactCard | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [received, setReceived] = useState<{ from: ContactCard; entries: SharedEntry[] } | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [senderOk, setSenderOk] = useState(false);
  const me = props.vault.identity();
  const myWords = fingerprintWords(me.pub);
  const back = () => {
    setTab('menu');
    setError(null);
    setDone(null);
  };
  const saveName = (v: string) => {
    setName(v);
    localStorage.setItem('postqkey:name', v);
  };

  const help = (
    <>
      <p>Para compartir una cuenta con alguien de confianza, esa persona te manda su tarjeta de contacto (un archivo). Vos le mandás un paquete cifrado que solo ella puede abrir.</p>
      <p>Antes de mandar, llamala y confirmen que las 12 palabras de su tarjeta coinciden. Así sabés que el archivo es de ella y no de un impostor.</p>
    </>
  );

  if (tab === 'card') {
    return (
      <Screen title="Mi tarjeta de contacto" onBack={back} help={help}>
        <p>Mandale este archivo a quien quiera compartirte cuentas. No tiene nada secreto.</p>
        <Field label="Tu nombre" value={name} onChange={saveName} />
        <p>Tus 12 palabras de verificación:</p>
        <p className="phrase">{myWords}</p>
        <button className="primary" disabled={!name.trim()} onClick={() => download('postqkey-contacto.json', JSON.stringify(contactCard(me, name.trim()), null, 2), 'application/json')}>
          Descargar mi tarjeta
        </button>
      </Screen>
    );
  }

  if (tab === 'send') {
    const words = recipient ? contactWords(recipient) : '';
    return (
      <Screen title="Compartir cuentas" onBack={back} help={help}>
        <div className="field">
          <label htmlFor="card">1. Tarjeta de contacto de la otra persona</label>
          <input
            id="card"
            type="file"
            accept=".json,application/json"
            onChange={async (e) => {
              setError(null);
              setConfirmed(false);
              try {
                setRecipient(parseContactCard(await readJson(e.target)));
              } catch (err) {
                setRecipient(null);
                setError(err instanceof Error ? err.message : String(err));
              }
            }}
          />
        </div>
        {recipient && (
          <>
            <p>
              2. Llamá a <b>{recipient.name || 'esa persona'}</b> y pedile que te lea sus 12 palabras. Tienen que ser exactamente estas:
            </p>
            <p className="phrase">{words}</p>
            <label className="check">
              <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
              Las palabras coinciden
            </label>
          </>
        )}
        {recipient && confirmed && (
          <>
            <fieldset className="tiers">
              <legend>3. Elegí qué cuentas compartir</legend>
              {props.entries.map((e) => (
                <label key={e.id} className="check">
                  <input
                    type="checkbox"
                    checked={selected.has(e.id)}
                    onChange={(ev) => {
                      const next = new Set(selected);
                      if (ev.target.checked) next.add(e.id);
                      else next.delete(e.id);
                      setSelected(next);
                    }}
                  />
                  {e.title}
                </label>
              ))}
            </fieldset>
            <Field label="Tu nombre (lo va a ver quien reciba)" value={name} onChange={saveName} />
            <button
              className="primary"
              disabled={selected.size === 0 || !name.trim()}
              onClick={() => {
                const chosen = props.entries
                  .filter((e) => selected.has(e.id))
                  .map(({ title, url, username, password, notes }) => ({ title, url, username, password, notes }));
                const pkg = createShare(me, name.trim(), recipient, chosen);
                download(`postqkey-para-${(recipient.name || 'contacto').replace(/[^\p{L}\p{N}]+/gu, '-')}.json`, JSON.stringify(pkg), 'application/json');
                setDone(`Listo. Mandale el archivo a ${recipient.name || 'esa persona'} por mail o Proton Drive: solo esa persona puede abrirlo.`);
              }}
            >
              Crear paquete cifrado
            </button>
            {done && <p className="ok-banner">{done}</p>}
          </>
        )}
        <ErrorBox message={error} />
      </Screen>
    );
  }

  if (tab === 'receive') {
    return (
      <Screen title="Recibir cuentas compartidas" onBack={back} help={help}>
        <div className="field">
          <label htmlFor="pkg">Archivo que te mandaron</label>
          <input
            id="pkg"
            type="file"
            accept=".json,application/json"
            onChange={async (e) => {
              setError(null);
              setReceived(null);
              setSenderOk(false);
              try {
                const r = openShare(me, await readJson(e.target));
                setReceived({ from: r.from, entries: r.entries });
              } catch (err) {
                setError(err instanceof Error ? err.message : String(err));
              }
            }}
          />
        </div>
        {received && (
          <>
            <p>
              Dice venir de <b>{received.from.name || 'alguien'}</b>. Cualquiera puede poner un nombre: lo que prueba quién es son sus 12 palabras de
              verificación:
            </p>
            <p className="phrase">{contactWords(received.from)}</p>
            <label className="check">
              <input type="checkbox" checked={senderOk} onChange={(e) => setSenderOk(e.target.checked)} />
              Llamé a esa persona y me leyó estas mismas palabras
            </label>
            <ul>
              {received.entries.map((e, i) => (
                <li key={i}>{e.title}</li>
              ))}
            </ul>
            <button
              className="primary"
              disabled={!!done || !senderOk}
              onClick={async () => {
                await props.onImport(received.entries, received.from.name);
                setDone(`Se guardaron ${received.entries.length} cuenta(s) en tu bóveda.`);
              }}
            >
              Guardar en mi bóveda
            </button>
            {done && <p className="ok-banner">{done}</p>}
          </>
        )}
        <ErrorBox message={error} />
      </Screen>
    );
  }

  return (
    <Screen title="Compartir con alguien de confianza" onBack={props.onBack} help={help}>
      <p>Los paquetes se cifran con criptografía post-cuántica: solo los puede abrir la persona elegida, hoy y en el futuro.</p>
      <button className="primary" onClick={() => setTab('send')}>
        Compartir cuentas
      </button>
      <button className="secondary" onClick={() => setTab('receive')}>
        Recibir cuentas
      </button>
      <button className="secondary" onClick={() => setTab('card')}>
        Mi tarjeta de contacto
      </button>
    </Screen>
  );
}
