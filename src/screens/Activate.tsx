import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { db } from '../db/db';
import { fromGoodreads, parseCSV } from '../io/adapters';
import { commitImport, planImport } from '../io/merge';

const USED = 'This link was already set up in another browser before it could be reused. Ask for a fresh link.';

interface LibraryPackage {
  csv: string;
  jackets: Record<string, string>;
}

function bytes(base64: string) {
  return Uint8Array.from(atob(base64.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
}

/** A stable id for this link (SHA-256 of the key, shaped as a UUID). The key itself never leaves the phone. */
export async function receiverFor(keyText: string) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('01-book-app receiver:' + keyText)));
  const b = digest.slice(0, 16);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const hex = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** Pulls a setup link's invite and key out of pasted text. */
export function parseSetupLink(text: string): { invite: string; key: string } | null {
  const m = text.match(/activate\/([A-Za-z0-9_-]{43})\/([A-Za-z0-9_-]{43})(?![A-Za-z0-9_-])/);
  return m ? { invite: m[1], key: m[2] } : null;
}

async function saveLibrary(invite: string, keyText: string) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(invite) || !/^[A-Za-z0-9_-]{43}$/.test(keyText)) {
    throw new Error('This setup link is incomplete.');
  }
  const marker = 'enrolled-' + invite;
  if (await db.settings.get(marker)) return;
  const ownerKey = 'enrollment-device-' + invite;
  // The receiver comes from the link itself, so the same link restores the library in Safari, in the
  // Home Screen app, or after the phone clears website data. A browser that already set up with an
  // earlier random receiver keeps using it.
  const linkReceiver = await receiverFor(keyText);
  const receiver = await db.transaction('rw', db.settings, async () => {
    const previous = await db.settings.get(ownerKey);
    if (previous) return String(previous.value);
    await db.settings.put({key: ownerKey, value: linkReceiver});
    return linkReceiver;
  });
  const endpoint = 'https://script.google.com/macros/s/AKfycbzoG7vFRJT71ycKrgw2LvXdRSBb_IZkxkfTswcWlcq-gIegsMR8LBTtXVHzE5vI1RSF/exec';
  const response = await fetch(endpoint, {method:'POST', body: JSON.stringify({invite,receiver}), credentials:'omit', cache:'no-store', referrerPolicy:'no-referrer'});
  if (response.status === 409) throw new Error(USED);
  if (!response.ok) throw new Error('Could not retrieve the library. Open this link again in the same browser.');
  const result = await response.json();
  if (result.error === 'used') throw new Error(USED);
  if (typeof result.payload !== 'string') throw new Error('This invitation could not be redeemed.');
  const data = bytes(result.payload);
  const key = await crypto.subtle.importKey('raw', bytes(keyText), 'AES-GCM', false, ['decrypt']);
  const plaintext = await crypto.subtle.decrypt({name:'AES-GCM',iv:data.slice(0,12)},key,data.slice(12));
  const stream = new Blob([plaintext]).stream().pipeThrough(new DecompressionStream('gzip'));
  const pkg: LibraryPackage = await new Response(stream).json();
  const records = fromGoodreads(parseCSV(pkg.csv).rows);
  const jackets = new Map(Object.entries(pkg.jackets).map(([id, jpg]) => [id,new Blob([bytes(jpg)],{type:'image/jpeg'})]));
  if (!records.length || records.length !== jackets.size || records.some(r => !jackets.has(r.externalIds.goodreads))) {
    throw new Error('The library package is incomplete.');
  }
  await db.transaction('rw',[db.books,db.authors,db.copies,db.readThroughs,db.notes,db.preorders,db.settings],async () => {
    if (await db.settings.get(marker)) return;
    const plan = await planImport(records);
    await commitImport(plan,{label:'Private library setup'});
    const books = await db.books.toArray();
    const byId = new Map(books.map(b=>[b.externalIds.goodreads,b]));
    for (const item of plan) {
      const id = item.record.externalIds.goodreads;
      const book = byId.get(id) ?? books.find(b=>b.id===item.bookId);
      if (!book) throw new Error('A book could not be saved.');
      if (!book.customCover) await db.books.update(book.id,{customCover:jackets.get(id)});
    }
    await db.settings.put({key:marker,value:true});
  });
}

export default function Activate() {
  const { invite='', key='' } = useParams();
  const navigate = useNavigate();
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const valid = /^[A-Za-z0-9_-]{43}$/.test(invite) && /^[A-Za-z0-9_-]{43}$/.test(key);
  // Already on this phone: go straight to her books.
  useEffect(() => {
    if (!valid) return;
    db.settings.get('enrolled-' + invite).then((done) => { if (done) navigate('/library', {replace:true}); }).catch(() => {});
  }, [valid, invite, navigate]);
  async function openLibrary() {
    setBusy(true);
    setError('');
    try {
      await saveLibrary(invite,key);
      navigate('/library',{replace:true});
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Setup could not finish. Try again in this browser.');
      setBusy(false);
    }
  }
  return <main className="mx-auto max-w-md p-6 pt-safe">
    <h1 className="font-serif text-3xl">Your private library</h1>
    <p className="my-4">Save your books and covers on this phone. You can open this link again any time: it brings your library back if it's ever missing.</p>
    {valid
      ? <button className="btn-primary" disabled={busy} onClick={openLibrary}>{busy ? 'Saving your library…' : 'Save my library'}</button>
      : <p role="alert" className="mt-4">This setup link is incomplete. Copy the whole link from the message and open it again.</p>}
    {error && <p role="alert" className="mt-4">{error}</p>}
    {valid && <p className="mt-6 text-sm text-muted">Using the app from your Home Screen? Copy this link, open the app, and paste it in Settings → Library setup link.</p>}
  </main>;
}
