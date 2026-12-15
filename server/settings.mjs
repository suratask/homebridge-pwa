// Simple plugin settings for the app. Passwords and other sign-in details never leave the server:
// the app gets only the fields below, and a change is put into the plugin's current settings here.

const SECRET = /pass(word|code|phrase)?|token|secret|encrypt|credential|\bpins?\b|auth|cookie|session|e-?mail|user|log-?in|sign-?in|account|uuid|\bids?\b|serial|\bkey|\burl\b|\bip\b|address|host/i;
/** Set up on the plugin's own page: the name (renaming a platform can make Homebridge add everything again), and its devices. */
const SKIP = new Set(['_bridge', 'platform', 'accessory', 'name']);
const ELSEWHERE = new Set(['devices']);
const MAX_ROWS = 50;

export const validPlugin = (n) => typeof n === 'string' && /^(@[\w.-]+\/)?homebridge-[\w.-]+$/.test(n) && n !== 'homebridge-config-ui-x';

const spaced = (k) => k.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ');
const sentence = (k) => { const s = spaced(k).toLowerCase(); return s.charAt(0).toUpperCase() + s.slice(1); };
const plain = (t, max = 400) => (typeof t === 'string' ? t.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim().slice(0, max) : '');
const isSecret = (key, s) => SECRET.test(spaced(key)) || SECRET.test(plain(s.title)) || ['password', 'email', 'uri'].includes(s.format) || s['x-schema-form']?.type === 'password';
const isText = (key, s) => s?.type === 'string' && !s.enum && !s.oneOf && !isSecret(key, s);

function optionsOf(s) {
  if (Array.isArray(s.enum)) return s.enum.map((value, i) => ({ value, label: String(s.enumNames?.[i] ?? value) }));
  const list = s.oneOf ?? s.anyOf;
  if (!Array.isArray(list)) return null;
  const out = list.map((o) => ({ value: o.const ?? (o.enum?.length === 1 ? o.enum[0] : undefined), label: plain(o.title) || String(o.const ?? o.enum?.[0]) }));
  return out.every((o) => ['string', 'number', 'boolean'].includes(typeof o.value)) ? out : null;
}

/** How to show one setting, or null if it belongs on the Homebridge website. */
function fieldOf(key, s) {
  if (!s || typeof s !== 'object' || ELSEWHERE.has(key) || isSecret(key, s)) return null;
  const base = { key, title: plain(s.title, 100) || sentence(key), description: plain(s.description), default: s.default };
  const options = optionsOf(s);
  if (options) return s.type === 'array' ? null : { ...base, type: 'choice', options };
  if (s.oneOf || s.anyOf) return null;
  switch (s.type) {
    case 'boolean': return { ...base, type: 'switch' };
    case 'integer': case 'number': return { ...base, type: 'number', whole: s.type === 'integer', min: s.minimum, max: s.maximum };
    case 'string': return { ...base, type: 'text', max: Math.min(s.maxLength ?? 500, 500), placeholder: plain(s.placeholder, 100) };
    case 'array': {
      if (!s.items || Array.isArray(s.items)) return null;
      const choices = optionsOf(s.items);
      if (choices) return { ...base, type: 'choices', options: choices };
      if (isText(key, s.items)) return { ...base, type: 'rows', columns: [{ key: '', title: plain(s.items.title, 100) || 'Text', max: Math.min(s.items.maxLength ?? 500, 500) }] };
      const props = Object.entries(s.items.properties ?? {});
      // Only if every column can be shown, so that nothing is lost when a row is edited.
      if (s.items.type !== 'object' || !props.length || props.length > 4 || !props.every(([k, p]) => isText(k, p))) return null;
      return { ...base, type: 'rows', columns: props.map(([k, p]) => ({ key: k, title: plain(p.title, 100) || sentence(k), placeholder: plain(p.placeholder, 100), max: Math.min(p.maxLength ?? 500, 500) })) };
    }
    default: return null;
  }
}

/** Whether a saved value has the shape its field can show. Anything else is left to the Homebridge website. */
function shows(f, v) {
  if (v === undefined || v === null) return true;
  switch (f.type) {
    case 'switch': return typeof v === 'boolean';
    case 'number': return typeof v === 'number';
    case 'text': return typeof v === 'string';
    case 'choice': return f.options.some((o) => o.value === v);
    case 'choices': return Array.isArray(v) && v.every((x) => f.options.some((o) => o.value === x));
    case 'rows': return Array.isArray(v) && v.length <= MAX_ROWS && v.every((r) => (f.columns[0].key === '' ? typeof r === 'string'
      : r && typeof r === 'object' && Object.entries(r).every(([k, x]) => typeof x === 'string' && f.columns.some((c) => c.key === k))));
    default: return false;
  }
}

export function fieldsOf(schema, block) {
  const props = schema?.properties ?? {};
  const fields = [], elsewhere = [];
  for (const [key, s] of Object.entries(props)) {
    if (SKIP.has(key)) continue;
    const f = fieldOf(key, s);
    if (f && shows(f, block[key])) fields.push({ ...f, value: block[key] ?? f.default ?? null, required: schema.required?.includes(key) || s.required === true });
    else elsewhere.push(plain(s?.title, 100) || sentence(key));
  }
  return { fields, elsewhere };
}

const wrong = (message) => Object.assign(new Error(message), { status: 400 });

/** The value to save, or an error in plain words. */
export function checked(f, v) {
  const text = (x, max, title) => {
    if (typeof x !== 'string') throw wrong(`${title}: that isn't text.`);
    if (x.length > max) throw wrong(`${title} can have at most ${max} characters.`);
    return x.trim();
  };
  switch (f.type) {
    case 'switch': if (typeof v !== 'boolean') throw wrong(`${f.title}: choose on or off.`); return v;
    case 'number':
      if (v === null && !f.required) return undefined;
      if (typeof v !== 'number' || !Number.isFinite(v) || (f.whole && !Number.isInteger(v))) throw wrong(`${f.title} must be a ${f.whole ? 'whole ' : ''}number.`);
      if (v < (f.min ?? -Infinity)) throw wrong(`${f.title} must be at least ${f.min}.`);
      if (v > (f.max ?? Infinity)) throw wrong(`${f.title} can be at most ${f.max}.`);
      return v;
    case 'text': { const t = text(v, f.max, f.title); if (!t && f.required) throw wrong(`${f.title} can't be empty.`); return t || undefined; }
    case 'choice': if (!f.options.some((o) => o.value === v)) throw wrong(`${f.title}: choose one from the list.`); return v;
    case 'choices': if (!Array.isArray(v) || !v.every((x) => f.options.some((o) => o.value === x))) throw wrong(`${f.title}: choose from the list.`); return [...new Set(v)];
    case 'rows': {
      if (!Array.isArray(v) || v.length > MAX_ROWS) throw wrong(`${f.title} can have at most ${MAX_ROWS} entries.`);
      if (f.columns[0].key === '') return v.map((r) => text(r, f.columns[0].max, f.title)).filter(Boolean);
      const rows = v.map((r) => Object.fromEntries(f.columns.map((c) => [c.key, text(r?.[c.key] ?? '', c.max, c.title)])));
      const used = rows.filter((r) => Object.values(r).some(Boolean));
      if (used.some((r) => Object.values(r).some((x) => !x))) throw wrong(`${f.title}: fill in every box, or remove the entry.`);
      return used;
    }
    default: throw wrong("This setting can't be changed here.");
  }
}

/** `ui(method, path, body)` asks the Homebridge UI as the signed-in person. */
export async function loadSettings(ui, plugin) {
  const name = encodeURIComponent(plugin);
  const [schema, blocks] = await Promise.all([ui('GET', `/api/plugins/config-schema/${name}`).catch(() => null), ui('GET', `/api/config-editor/plugin/${name}`)]);
  if (!Array.isArray(blocks) || !blocks.length) return { state: 'unset' };
  if (!schema?.schema?.properties || blocks.length > 1) return { state: 'elsewhere' };
  const block = blocks[0];
  return { state: 'ok', block, ...fieldsOf(schema.schema, block) };
}

export async function saveSettings(ui, plugin, changes) {
  const now = await loadSettings(ui, plugin);
  if (now.state !== 'ok') throw wrong('Change this plugin on the Homebridge website.');
  const block = { ...now.block };
  for (const [key, v] of Object.entries(changes && typeof changes === 'object' ? changes : {})) {
    const f = now.fields.find((x) => x.key === key);
    if (!f) throw wrong("This setting can't be changed here.");
    const value = checked(f, v);
    if (value === undefined) delete block[key]; else block[key] = value;
  }
  // Homebridge keeps a copy of the old settings by itself each time.
  await ui('POST', `/api/config-editor/plugin/${encodeURIComponent(plugin)}`, [block]);
}
