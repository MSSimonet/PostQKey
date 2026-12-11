import { useState } from 'react';
import type { Entry, NewEntry, RotationTier } from '../vault/types';
import { Field, Screen, generatePassword } from './kit';

const TIERS: { value: RotationTier; label: string; hint: string }[] = [
  { value: 'guided', label: 'Común', hint: 'La app te guía para cambiarla. Ej.: Booking, Mercado Libre, redes.' },
  { value: 'manual', label: 'Crítica', hint: 'Solo la cambiás vos, con cuidado. Ej.: banco, ARCA, cripto, correo principal.' },
  { value: 'auto', label: 'Técnica', hint: 'Claves de API o bases de datos que se pueden cambiar automáticamente.' },
];

export function EntryForm(props: { initial?: Entry; onSave: (e: NewEntry) => void; onCancel: () => void; onDelete?: () => void }) {
  const i = props.initial;
  const [title, setTitle] = useState(i?.title ?? '');
  const [url, setUrl] = useState(i?.url ?? '');
  const [username, setUsername] = useState(i?.username ?? '');
  const [password, setPassword] = useState(i?.password ?? '');
  const [notes, setNotes] = useState(i?.notes ?? '');
  const [tier, setTier] = useState<RotationTier>(i?.tier ?? 'guided');
  const [usesPasskey, setUsesPasskey] = useState(i?.usesPasskey ?? false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  return (
    <Screen
      title={i ? `Editar ${i.title}` : 'Agregar una cuenta'}
      onBack={props.onCancel}
      help={<p>Completá el nombre del sitio y la clave. Si no sabés qué tipo elegir, dejá "Común". Lo demás es opcional.</p>}
    >
      <Field label="Nombre (ej.: Booking)" value={title} onChange={setTitle} />
      <Field label="Dirección web (opcional)" value={url} onChange={setUrl} type="url" />
      <Field label="Usuario o correo" value={username} onChange={setUsername} />
      <Field label="Contraseña" value={password} onChange={setPassword} />
      <button className="secondary" onClick={() => setPassword(generatePassword())}>
        Crear una contraseña segura
      </button>
      <fieldset className="tiers">
        <legend>¿Qué tan importante es esta cuenta?</legend>
        {TIERS.map((t) => (
          <label key={t.value} className="radio">
            <input type="radio" name="tier" checked={tier === t.value} onChange={() => setTier(t.value)} />
            <span>
              <b>{t.label}</b>
              <br />
              <span className="hint">{t.hint}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <label className="check">
        <input type="checkbox" checked={usesPasskey} onChange={(e) => setUsesPasskey(e.target.checked)} />
        Ya entro con passkey (huella o llave) en este sitio
      </label>
      <Field label="Notas (opcional)" value={notes} onChange={setNotes} multiline />
      <button
        className="primary"
        disabled={!title.trim() || (!password && !usesPasskey)}
        onClick={() => props.onSave({ title: title.trim(), url: url.trim(), username, password, notes, tier, usesPasskey })}
      >
        Guardar
      </button>
      {props.onDelete &&
        (confirmDelete ? (
          <div className="error" role="alert">
            <p>¿Seguro? La cuenta se borra de la bóveda y no se puede deshacer.</p>
            <button className="danger-button" onClick={props.onDelete}>
              Sí, borrar
            </button>
            <button className="secondary" onClick={() => setConfirmDelete(false)}>
              No, dejarla
            </button>
          </div>
        ) : (
          <button className="link danger" onClick={() => setConfirmDelete(true)}>
            Borrar esta cuenta
          </button>
        ))}
    </Screen>
  );
}
