// One-off diagnostic for the Cooper Hewitt GraphQL API: slow, prints rate-limit headers.
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function gql(label, query) {
  const r = await fetch('https://api.cooperhewitt.org/', { method: 'POST', headers: { 'Content-Type': 'application/json', 'User-Agent': 'frmfndr-index/1.0' }, body: JSON.stringify({ query }) });
  const h = {}; for (const [k, v] of r.headers) if (/rate|limit|retry|quota/i.test(k)) h[k] = v;
  const t = await r.text();
  console.log(`\n===== ${label} status ${r.status} headers ${JSON.stringify(h)}\n${t.slice(0, 5000)}`);
}
await gql('sample A', '{ object(general: "chair", hasImages: true, size: 2, page: 1) { id identifier title summary multimedia } }');
await sleep(20000);
await gql('sample B', '{ object(general: "lamp", hasImages: true, size: 2, page: 1) { id date department maker medium type } }');
await sleep(20000);
await gql('Object type', '{ __type(name: "Object") { fields { name type { name kind ofType { name kind } } } } }');
await sleep(20000);
await gql('sample C', '{ object(general: "radio", hasImages: true, size: 3, page: 1) { id title } }');
