import { db } from '../db/db';
import { searchBooks, resizeImage } from './metadata';

const attempts = new Map<string, number>();
let queue = Promise.resolve();
const normalize = (text: string) => text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();

export function findMissingCover(id: string) {
  if (!navigator.onLine || Date.now() - (attempts.get(id) ?? 0) < 600_000) return;
  attempts.set(id, Date.now());
  queue = queue.then(async () => {
    const book = await db.books.get(id);
    if (!book || book.customCover) return;
    const author = book.authorIds[0] && (await db.authors.get(book.authorIds[0]))?.name;
    if (!author && !book.isbn13 && !book.isbn10) return;
    const isbn = book.isbn13 || book.isbn10;
    const queries = [...new Set([isbn, author && (book.title + ' ' + author)].filter((q): q is string => !!q))];
    const tried = new Set([book.coverUrl]);
    for (const query of queries) {
      const { results } = await searchBooks(query);
      for (const r of results) {
        const url = r.coverUrl;
        if (!url || tried.has(url)) continue;
        const sameEdition = !!isbn && (r.isbn13 === isbn || r.isbn10 === isbn);
        const sameWork = author && normalize(r.title) === normalize(book.title) && r.authors.some(a => normalize(a) === normalize(author));
        if (!sameEdition && !sameWork) continue;
        tried.add(url);
        let image: Blob | undefined;
        try {
          const res = await fetch(url,{signal:AbortSignal.timeout(10000)});
          if (!res.ok) continue;
          const source = await res.blob();
          const bitmap = await createImageBitmap(source);
          const valid = bitmap.width > 16 && bitmap.height > 16;
          bitmap.close();
          if (!valid) continue;
          image = source.size <= 256_000 ? source : await resizeImage(source,600);
        } catch {
          // Some image servers allow display but do not allow reading the bytes.
          const probe = new Image();
          probe.src = url;
          try { await Promise.race([probe.decode(),new Promise((_,reject)=>setTimeout(reject,10000))]); } catch {continue;}
          if (probe.naturalWidth <= 16 || probe.naturalHeight <= 16) continue;
        }
        await db.transaction('rw',db.books,async () => {
          const current = await db.books.get(id);
          if (!current || current.customCover || current.coverUrl !== book.coverUrl) return;
          await db.books.update(id,image ? {coverUrl:url, customCover:image} : {coverUrl:url});
        });
        return;
      }
    }
  }).catch(() => { /* A later visit can retry a temporarily unavailable provider. */ });
}
