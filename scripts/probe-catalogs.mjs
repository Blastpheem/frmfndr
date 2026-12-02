// One-off diagnostic: prints sample responses from the museum APIs (run via the "Probe catalogs" workflow).
const UA = { 'User-Agent': 'frmfndr-index/1.0 (https://github.com/Blastpheem/frmfndr)', 'AIC-User-Agent': 'frmfndr (https://github.com/Blastpheem/frmfndr)' };
const show = (label, x) => console.log(`\n===== ${label}\n` + JSON.stringify(x, null, 1).slice(0, 6000));
async function j(url, opts = {}) {
  const r = await fetch(url, { ...opts, headers: { ...UA, ...(opts.headers || {}) } });
  const t = await r.text();
  try { return { status: r.status, body: JSON.parse(t) }; } catch { return { status: r.status, body: t.slice(0, 1500) }; }
}
// Art Institute of Chicago
show('AIC search', await j('https://api.artic.edu/api/v1/artworks/search?q=chair&limit=3&fields=id,title,image_id,artist_display,date_display,department_title,classification_titles,material_titles,style_titles,term_titles,is_public_domain,thumbnail,artwork_type_title'));
show('AIC departments', await j('https://api.artic.edu/api/v1/departments?limit=40&fields=id,title'));
// V&A
show('V&A search', await j('https://api.vam.ac.uk/v2/objects/search?q=lamp&images_exist=1&page_size=2&response_format=json'));
// Cooper Hewitt GraphQL
const gql = (query) => j('https://api.cooperhewitt.org/', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ query }) });
show('CH introspection Query', await gql('{ __type(name: "Query") { fields { name args { name type { name kind ofType { name kind } } } type { name kind ofType { name kind } } } } }'));
const obj = await gql('{ __schema { queryType { name } } }'); show('CH schema', obj);
const t = await gql('{ __type(name: "Object") { name fields { name type { name kind ofType { name kind } } } } }'); show('CH Object type', t);
show('CH sample A', await gql('{ object(general: "chair", hasImages: true, size: 2, page: 1) { id identifier title summary multimedia } }'));
show('CH sample B', await gql('{ object(general: "chair", hasImages: true, size: 2, page: 1) { id summary date department maker medium material url } }'));
