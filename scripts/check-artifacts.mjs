// Confere a rastreabilidade entre PRD, contratos, relatórios e arquivo de estado.
// Uso: node scripts/check-artifacts.mjs [--entrega]
// Com --entrega, exige também que todas as features estejam concluídas.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const delivery = process.argv.includes('--entrega');
const problems = [];
const check = (condition, message) => condition || problems.push(message);
const read = (path) => readFileSync(join(root, path), 'utf8');

const prd = read('docs/PRD.md');

// Critérios: "- **F01-C1** (R13): ..." e "- **XF-01** (F02 ← F01; R13): ..."
const criteria = new Map();
for (const [, id, scope] of prd.matchAll(/^- \*\*((?:F\d\d-C\d+|X[FW]-\d\d))\*\* \(([^)]*)\):/gm)) {
  check(!criteria.has(id), `PRD: critério ${id} repetido`);
  criteria.set(id, scope);
}

// Grafo: "| F03 | F01, F02 | 3 |"
const features = new Map();
for (const [, id, deps, wave] of prd.matchAll(/^\| (F\d\d) \| ([^|]+) \| (\d+) \|$/gm)) {
  features.set(id, { deps: deps.match(/F\d\d/g) ?? [], wave: Number(wave) });
}
check(features.size >= 5, `PRD: ${features.size} features no grafo (mínimo: 5)`);

const waveSizes = new Map();
for (const { wave } of features.values()) waveSizes.set(wave, (waveSizes.get(wave) ?? 0) + 1);
check(
  [...waveSizes.values()].some((size) => size >= 2),
  'PRD: nenhuma wave tem 2 ou mais features',
);

const pairs = new Set();
for (const [id, scope] of criteria) {
  const pair = /(F\d\d) ← (F\d\d)/.exec(scope);
  if (id.startsWith('XF')) {
    check(pair, `PRD: ${id} não diz quem consome de quem`);
    if (pair) {
      pairs.add(`${pair[1]}←${pair[2]}`);
      check(
        features.get(pair[1])?.deps.includes(pair[2]),
        `PRD: ${id} cita ${pair[1]} ← ${pair[2]}, que não está no grafo`,
      );
    }
  }
}
for (const [id, { deps, wave }] of features) {
  for (const dep of deps) {
    check(pairs.has(`${id}←${dep}`), `PRD: a dependência ${id} ← ${dep} não tem critério XF`);
    check((features.get(dep)?.wave ?? 99) < wave, `PRD: ${id} não vem depois de ${dep}`);
  }
}

const scopes = [...criteria.values()].join(' ');
for (let n = 1; n <= 13; n++) {
  const rule = `R${String(n).padStart(2, '0')}`;
  check(scopes.includes(rule), `PRD: a regra ${rule} não é citada em nenhum critério`);
}

// Contratos: mapeamento "| F01-C1 | F01-I01, F01-I02 |" e itens "### F01-I01 · título"
const state = JSON.parse(read('docs/state.json'));
const featureDirs = readdirSync(join(root, 'docs/features'));
const covered = new Set();

for (const id of features.keys()) {
  const dir = featureDirs.find((name) => name.startsWith(`${id}-`));
  check(dir, `${id}: sem pasta em docs/features`);
  if (!dir) continue;
  const base = `docs/features/${dir}`;
  const missing = ['spec.md', 'plan.md', 'contract.md'].filter(
    (file) => !existsSync(join(root, base, file)),
  );
  check(missing.length === 0, `${id}: falta ${missing.join(', ')}`);
  if (missing.length) continue;

  const contract = read(`${base}/contract.md`);
  const items = new Set([...contract.matchAll(/^### (F\d\d-I\d\d) · /gm)].map((m) => m[1]));
  const mapped = new Set();
  for (const [, criterion, list] of contract.matchAll(
    /^\| ((?:F\d\d-C\d+|X[FW]-\d\d)) \| ([^|]+) \|$/gm,
  )) {
    const ids = list.match(/F\d\d-I\d\d/g) ?? [];
    check(criteria.has(criterion), `${id}: contrato mapeia ${criterion}, que não está no PRD`);
    check(ids.length > 0, `${id}: ${criterion} sem item no contrato`);
    for (const item of ids) {
      check(items.has(item), `${id}: ${criterion} aponta para ${item}, que não existe`);
      mapped.add(item);
    }
    covered.add(criterion);
    if (criterion.startsWith('X')) {
      check(criteria.get(criterion)?.includes(id), `${id}: mapeia ${criterion}, que não a envolve`);
    }
  }
  for (const item of items) check(mapped.has(item), `${id}: o item ${item} não cobre critério`);
  for (const criterion of criteria.keys()) {
    if (criterion.startsWith(`${id}-`)) {
      check(covered.has(criterion), `${id}: ${criterion} não está mapeado no contrato`);
    }
  }

  // Estado e relatório mais recente
  const entry = state.features[id];
  check(entry, `${id}: ausente de docs/state.json`);
  if (!entry) continue;
  check(!delivery || entry.status === 'concluida', `${id}: status "${entry.status}" na entrega`);
  if (entry.status !== 'concluida') continue;

  const reportsDir = join(root, base, 'reports');
  const reports = existsSync(reportsDir) ? readdirSync(reportsDir).sort() : [];
  const latest = reports.length ? `${base}/reports/${reports.at(-1)}` : null;
  check(latest, `${id}: concluída sem relatório de avaliação`);
  check(
    entry.latestReport === latest,
    `${id}: o estado aponta para ${entry.latestReport}, mas o relatório mais recente é ${latest}`,
  );
  if (!latest) continue;
  const report = read(latest);
  for (const field of ['Data', 'Commit avaliado', 'Ferramenta', 'Modelo']) {
    check(
      new RegExp(`^- \\*\\*${field}:\\*\\* \\S`, 'm').test(report),
      `${latest}: falta "${field}"`,
    );
  }
  const verdicts = new Map(
    [...report.matchAll(/^\| (F\d\d-I\d\d) \| (\S+) \| [^|]*\S/gm)].map((m) => [m[1], m[2]]),
  );
  for (const item of items) {
    check(
      verdicts.get(item) === 'APROVADO',
      `${latest}: ${item} está ${verdicts.get(item) ?? 'sem veredito'}`,
    );
  }
}
for (const criterion of criteria.keys()) {
  check(covered.has(criterion), `${criterion} não aparece no mapeamento de nenhum contrato`);
}

if (problems.length) {
  console.error(problems.map((problem) => `REPROVADO: ${problem}`).join('\n'));
  process.exit(1);
}
const done = Object.values(state.features).filter((entry) => entry.status === 'concluida').length;
console.log(
  `Artefatos coerentes: ${features.size} features (${done} concluídas), ${criteria.size} critérios.`,
);
