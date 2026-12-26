import { useEffect, useMemo, useState } from 'preact/hooks';
import { rpc, KINDS, type Kind } from '../../lib/community';
import { link, toast } from '../util';
import { useSession, Gate, Area, Toggle, Rich, I, Offline, LIVE, qp, type MinorLite } from './ui';

type CourseLite = { code: string; title: string; minors: string[] };
const ORDER: Kind[] = ['question', 'discussion', 'showcase', 'story'];
const SUBMIT: Record<Kind, string> = { question: 'Post question', discussion: 'Start discussion', showcase: 'Share project', story: 'Post story' };
const PROMPTS: Record<Kind, { title: string; body: string }> = {
  question: { title: 'e.g. How much maths does the Data Science minor really need?', body: 'What you already know, what you are deciding, and what would help. Mention your branch and year if it matters.' },
  discussion: { title: 'e.g. Is it worth doing a minor alongside a dual degree?', body: 'Set out the question or idea. Others will reply underneath.' },
  showcase: { title: 'e.g. A drone flight controller from the Robotics minor project', body: 'What you built, which courses it came from, and what you would do differently. Add a link to the code or a demo.' },
  story: { title: 'e.g. Finance minor, three semesters in: what I wish I had known', body: 'How it went: the workload, the best and worst courses, how it fitted with your degree, whether it helped later.' },
};

export default function New({ minors, courses }: { minors: MinorLite[]; courses: CourseLite[] }) {
  if (!LIVE) return <Offline what="Posting is" />;
  const s = useSession();
  const [kind, setKind] = useState<Kind>(() => (ORDER.includes(qp('kind') as Kind) ? (qp('kind') as Kind) : 'question'));
  const draftKey = 'mm:draft:post';
  const saved = (() => { try { return JSON.parse(localStorage.getItem(draftKey) || 'null'); } catch { return null; } })();
  const [title, setTitle] = useState<string>(saved?.title || '');
  const [body, setBody] = useState<string>(saved?.body || '');
  const [minor, setMinor] = useState<string>(qp('minor') || saved?.minor || '');
  const [course, setCourse] = useState<string>(qp('course') || saved?.course || '');
  const [url, setUrl] = useState<string>(saved?.url || '');
  const [anon, setAnon] = useState(false);
  const [preview, setPreview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => { try { localStorage.setItem(draftKey, JSON.stringify({ title, body, minor, course, url })); } catch {} }, [title, body, minor, course, url]);
  const pool = useMemo(() => (minor ? courses.filter((c) => c.minors.includes(minor)) : courses), [minor, courses]);
  const codeOk = !course.trim() || courses.some((c) => c.code === course.trim().toUpperCase());
  const ready = title.trim().length >= 8 && body.trim().length >= 1 && codeOk && (kind !== 'showcase' || !url || /^https:\/\//.test(url));

  const submit = async (e: Event) => {
    e.preventDefault();
    if (!ready) return;
    setBusy(true); setErr('');
    try {
      const id = await rpc<number>('create_post', {
        p_kind: kind, p_title: title, p_body: body, p_minor: minor || null,
        p_course: course.trim() ? course.trim().toUpperCase() : null, p_url: url.trim() || null, p_anonymous: anon,
      });
      try { localStorage.removeItem(draftKey); } catch {}
      toast('Posted');
      location.href = link(`/community/thread/?id=${id}`);
    } catch (e: any) { setErr(e.message); setBusy(false); }
  };

  return (
    <Gate s={s} why="to post">
      <form class="composer" onSubmit={submit}>
        <fieldset class="kinds">
          <legend>What are you posting?</legend>
          <div class="kind-grid">
            {ORDER.map((k) => (
              <label class={`kind-o kt-${k} ${kind === k ? 'on' : ''}`}>
                <input type="radio" name="kind" value={k} checked={kind === k} onChange={() => setKind(k)} />
                <span class="ko-t">{KINDS[k].verb}</span>
                <span class="small muted">{KINDS[k].hint}</span>
              </label>
            ))}
          </div>
        </fieldset>

        <div class="field">
          <label for="n-t">{kind === 'question' ? 'Your question' : 'Title'}</label>
          <input id="n-t" type="text" value={title} minLength={8} maxLength={160} required placeholder={PROMPTS[kind].title} onInput={(e) => setTitle((e.target as HTMLInputElement).value)} />
          <p class="count small">{title.trim().length < 8 ? `${8 - title.trim().length} more ${title.trim().length === 7 ? 'character' : 'characters'} needed` : `${title.trim().length} / 160`}</p>
        </div>

        <div class="two-f">
          <div class="field">
            <label for="n-m">Minor <span class="muted">(optional)</span></label>
            <select id="n-m" value={minor} onChange={(e) => setMinor((e.target as HTMLSelectElement).value)}>
              <option value="">Not about one minor</option>
              {minors.map((m) => <option value={m.id}>{m.name}</option>)}
            </select>
          </div>
          <div class="field">
            <label for="n-c">Course code <span class="muted">(optional)</span></label>
            <input id="n-c" type="text" list="n-cl" value={course} placeholder="e.g. CS F320" autocomplete="off" aria-invalid={!codeOk} aria-describedby="n-c-h"
              onInput={(e) => setCourse((e.target as HTMLInputElement).value)} />
            <datalist id="n-cl">{pool.map((c) => <option value={c.code}>{c.title}</option>)}</datalist>
            <p id="n-c-h" class={`small ${codeOk ? 'muted' : 'err-t'}`}>{codeOk ? (minor ? `Suggestions show ${pool.length} courses in this minor.` : 'Any course from the handbook.') : "That code isn't in the handbook. Check the spacing, like CS F320."}</p>
          </div>
        </div>

        <div class="tabs-mini" role="tablist" aria-label="Write or preview">
          <button type="button" role="tab" aria-selected={!preview} class={!preview ? 'on' : ''} onClick={() => setPreview(false)}>Write</button>
          <button type="button" role="tab" aria-selected={preview} class={preview ? 'on' : ''} onClick={() => setPreview(true)} disabled={!body.trim()}>Preview</button>
        </div>
        {preview ? (
          <div class="preview card"><Rich text={body} /></div>
        ) : (
          <Area id="n-b" label="Details" value={body} set={setBody} max={8000} min={1} rows={10} required placeholder={PROMPTS[kind].body}
            hint={<>Blank lines make paragraphs. Lines starting with <code>-</code> become a list. Course codes like <code>CS F320</code> link to their page.</>} />
        )}

        <div class="field">
          <label for="n-u">Link <span class="muted">({kind === 'showcase' ? 'code, demo or write-up' : 'optional'})</span></label>
          <input id="n-u" type="url" value={url} placeholder="https://" onInput={(e) => setUrl((e.target as HTMLInputElement).value)} />
        </div>

        <Toggle checked={anon} set={setAnon} label="Post anonymously" hint="Your handle is hidden on the page. If it's reported, moderators can see who wrote it." />

        <div class="note small"><div>Keep it about minors and courses. Don't name faculty in complaints, and don't share anyone's personal details. <a href={link('/community/guidelines/')}>Guidelines</a></div></div>
        {err && <p class="err-t" role="alert">{err}</p>}
        <div class="row">
          <button class="btn" disabled={busy || !ready}><I n="arrow" />{busy ? 'Posting…' : SUBMIT[kind]}</button>
          <a class="btn ghost" href={link('/community/')}>Cancel</a>
          <span class="small muted">Drafts save on this device as you type.</span>
        </div>
      </form>
    </Gate>
  );
}
