// 글 파일(JSON)을 메모에 넣을 값으로 바꾼다. 모양이 틀리면 null.
export function parseTranscript(text, topics) {
  let o;
  try { o = JSON.parse(text.replace(/^\uFEFF/, '')); } catch { return null; }
  const lines = v => Array.isArray(v) ? v.filter(l => typeof l === 'string' && l.trim()).map(l => l.trimEnd()) : [];
  const body = lines(o?.body).slice(0, 500);
  if (!body.length) return null;
  return {
    title: typeof o.title === 'string' ? o.title.trim().slice(0, 100) : '',
    date: realDate(o.date) ? o.date : null,
    b: body,
    n: lines(o.notes).slice(0, 20),
    g: topics.filter(t => lines(o.topics).includes(t)),
  };
}

function realDate(s) {
  if (!/^20\d\d-\d\d-\d\d$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !isNaN(d) && d.toISOString().startsWith(s);
}
