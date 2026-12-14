import assert from 'node:assert/strict';
import ts from 'typescript';
import { readFileSync, readdirSync } from 'node:fs';
import { build } from 'esbuild';

const { outputFiles } = await build({ entryPoints: ['src/lib/public-i18n.tsx'], bundle: true, platform: 'node', format: 'esm', write: false });
const { PUBLIC_LANGUAGE_CODES, getDefaultPublicCopy, getCatalogBaseTranslation, getPublicLanguages } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString('base64')}`);
const pt = getDefaultPublicCopy('pt-BR');
const { corrections } = await import('./catalog/clean-public-descriptions.mjs');
for (const locale of ['pt-BR', 'en-US', 'es-ES', 'fr-FR']) {
  const payment = getDefaultPublicCopy(locale);
  assert.match(payment.paymentCpfNotice, /CPF/);
  assert.ok(payment.paymentVisitorNotice && payment.accountRequestMachine && payment.paymentStaffPendingWarning);
  for (const { before, after } of corrections) {
    const translated = getCatalogBaseTranslation(locale, before);
    assert.ok(translated && !/GTIN|NCM|UPC|pendente|pending|invisivel|reconciliado/i.test(translated), `${locale}: internal notes must not leak`);
    if (locale === 'pt-BR') assert.equal(translated, after);
    else assert.equal(translated, getCatalogBaseTranslation(locale, after));
  }
}
const placeholders = (text) => [...text.matchAll(/{{(\w+)}}/g)].map((match) => match[1]).sort();
const keys = new Set(PUBLIC_LANGUAGE_CODES.flatMap(code => Object.keys(getDefaultPublicCopy(code))));
const properNames = new Set(['Becoartes', 'WhatsApp', 'Pix', 'Becoartes Ltda • CNPJ 35.118.706.0001-37']);
const errors = [];
for (const dir of ['src/views/qr', 'src/components/common', 'src/components/shared', 'src/components/modals']) {
  for (const file of readdirSync(dir).filter(name => name.endsWith('.tsx'))) {
    const path = dir + '/' + file;
    const source = readFileSync(path, 'utf8');
    if (!dir.endsWith('/qr') && !source.includes('usePublicI18n')) continue;
    const tree = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true);
    function visit(node) {
      if (ts.isCallExpression(node) && node.expression.getText(tree) === 't') {
        function collect(value) {
          if (ts.isStringLiteralLike(value)) keys.add(value.text);
          if (ts.isConditionalExpression(value)) { collect(value.whenTrue); collect(value.whenFalse); }
        }
        if (node.arguments[0]) collect(node.arguments[0]);
      }
      let literal = '';
      if (ts.isJsxText(node)) literal = node.text;
      if (ts.isJsxAttribute(node) && ['placeholder', 'aria-label', 'title', 'alt'].includes(node.name.getText(tree))
          && node.initializer && ts.isStringLiteral(node.initializer)) literal = node.initializer.text;
      if (file === 'Loaders.tsx' && literal === 'Slideshow') return; // Internal slideshow, outside QR.
      if (/\p{L}{2}/u.test(literal) && !properNames.has(literal.trim())) errors.push(path + ' texto fixo ' + literal.trim().slice(0,60));
      ts.forEachChild(node, visit);
    }
    visit(tree);
  }
}

assert.equal(errors.length, 0, errors.join('\n'));
for (const locale of PUBLIC_LANGUAGE_CODES) {
  const copy = getDefaultPublicCopy(locale);
  for (const key of keys) {
    const source = pt[key];
    assert.ok(source?.trim(), "pt-BR missing " + key);
    assert.ok(copy[key]?.trim(), `${locale}: missing ${key}`);
    assert.deepEqual(placeholders(copy[key]), placeholders(source), `${locale}: interpolation ${key}`);
  }
}
assert.equal(getPublicLanguages().find((l) => l.code === 'fr-FR').enabled, true);
assert.equal(getPublicLanguages({ publicLanguages: [{ code: 'fr-FR', enabled: false }] }).find((l) => l.code === 'fr-FR').enabled, false);
assert.equal(getCatalogBaseTranslation('fr-FR', '  MARACUJÁ '), 'Fruit de la passion');
assert.equal(getCatalogBaseTranslation('fr-FR', 'Contra Filé Acebolado para 2 (batata inclusa)'), 'Faux-filet de bœuf aux oignons pour deux (frites incluses)');
for (const [source, title] of [
  ['Contra Filé Acebolado', 'Faux-filet de bœuf aux oignons'],
  ['contra-filé ACEBOLADO', 'Faux-filet de bœuf aux oignons'],
  ['Pastelzinhos', 'Pastelzinhos brésiliens frits'],
  ['Porção de Arroz', 'Portion de riz blanc'],
  ['Porção de Feijão', 'Portion de haricots'],
  ['Suco de Maçã 400ml', 'Jus de pomme 400 ml'],
  ['Suco de Maçã 400 ml', 'Jus de pomme 400 ml'],
]) assert.equal(getCatalogBaseTranslation('fr-FR', source), title);
assert.equal(getCatalogBaseTranslation('en-US', 'Contra Filé Acebolado'), 'Sirloin steak with onions');
assert.equal(getCatalogBaseTranslation('es-ES', 'Contra Filé Acebolado para 2 (batata inclusa)'), 'Lomo con cebolla para dos (papas incluidas)');
assert.match(getCatalogBaseTranslation('fr-FR', '4 unidades. sabor queijo, frango e carne'), /au fromage, au poulet ou au bœuf/);
assert.equal(getCatalogBaseTranslation('en-US', 'Escolha o sabor'), 'Choose your flavor');
assert.equal(getCatalogBaseTranslation('en-US', 'Caipirinha Artesanal'), 'Artisanal Caipirinha');
assert.equal(getCatalogBaseTranslation('en-US', 'Caipirgin Artesanal'), 'Artisanal Gin Caipirinha');
assert.equal(getCatalogBaseTranslation('fr-FR', 'Caipirgin Artesanal'), 'Caipirgin artisanale');
assert.equal(getCatalogBaseTranslation('es-ES', 'Caipirgin Artesanal'), 'Caipirgin artesanal');
assert.equal(getCatalogBaseTranslation('es-ES', 'Sabores artesanais'), 'Sabores artesanales');
assert.ok(getCatalogBaseTranslation('fr-FR', 'Chuva do Caju — caju, limão-siciliano e gengibre'));
assert.equal(getCatalogBaseTranslation('fr-FR', 'unknown new product'), undefined, 'Unknown products must keep their source text instead of inventing a translation.');

// Optional read-only snapshot: validate the entire currently visible production catalog.
const snapshotPath = process.env.QR_CATALOG_SNAPSHOT;
let checked = 0;
if (snapshotPath) {
  const snapshot = JSON.parse(readFileSync(snapshotPath, 'utf8'));
  const catalog = (snapshot.data || snapshot).catalogData;
  const categories = catalog.categories.filter((c) => c.visible !== false);
  const categoryIds = new Set(categories.map((c) => c.id));
  const products = catalog.menuItems.filter((p) => p.visible !== false && categoryIds.has(p.categoryId));
  const groups = catalog.modifierGroups.filter((g) => g.status === 'active');
  const sources = [...categories, ...products, ...groups, ...groups.flatMap((g) => g.modifiers.filter((m) => m.status === 'active'))];
  for (const item of sources) for (const field of ['name', 'description']) {
    if (!item[field]?.trim()) continue;
    for (const locale of PUBLIC_LANGUAGE_CODES) {
      assert.ok(getCatalogBaseTranslation(locale, item[field]), `${locale}: untranslated ${field}: ${item[field]}`);
      checked++;
    }
  }
}
const publicFrenchCatalogTitles = [
  "Omelete para 2 (batata inclusa)", "Calabresa para 2 (batata inclusa)", "Filé de Frango para 2 (batata inclusa)",
  "Omelete", "Calabresa", "Filé de Frango",
  "Contra Filé Acebolado", "BATE BURGUER", "Pastelzinhos",
  "Batata Frita", "Batata Frita Queijo Cremoso c/ Bacon", "Caipirinha",
  "Caipiroska", "Saquerinha", "Gin Tônica Nacional (Apogee)",
  "Negroni", "Heineken Zero Álcool", "Brahma Duplo Malte 600 ml",
  "Porção de Arroz", "Porção de Feijão", "Ovo Frito",
  "Água Sem Gás", "Água Com Gás", "Guaraná Antarctica",
  "Coca-Cola Lata", "Coca-Cola Zero Lata", "Água Tônica FYS 350ml",
  "Suco de Uva 400ml", "Suco de Maçã 400ml", "Cachaça Jambu",
  "Cachaça", "Vodka Premium", "Gin",
];
for (const title of publicFrenchCatalogTitles) assert.ok(getCatalogBaseTranslation('fr-FR', title), `fr-FR: missing public catalog title: ${title}`);

const frenchSnapshotPath = process.env.QR_FRENCH_CATALOG_SNAPSHOT;
let checkedFrenchFields = 0;
if (frenchSnapshotPath) {
  const root = JSON.parse(readFileSync(frenchSnapshotPath, 'utf8'));
  const snapshot = root.data ?? root;
  const { categories, menuItems, modifierGroups } = snapshot.catalogData;
  const activeCategories = categories.filter((category) => category.visible !== false);
  const activeCategoryIds = new Set(activeCategories.map((category) => category.id));
  const activeItems = menuItems.filter((item) => item.visible !== false && activeCategoryIds.has(item.categoryId));
  const modifiers = modifierGroups.filter((group) => group.status === 'active');
  const config = getPublicLanguages(snapshot.savedSettings).find((language) => language.code === 'fr-FR');
  assert.ok(config?.enabled && activeItems.length > 0, 'Expected the French public menu with visible products.');
  for (const item of [...activeCategories, ...activeItems, ...modifiers, ...modifiers.flatMap((group) => group.modifiers.filter((option) => option.status === 'active'))]) {
    assert.ok(item.name?.trim(), 'A public catalog entry must have a title.');
    for (const field of ['name', 'description']) {
      const source = item[field]?.trim();
      if (!source) continue;
      assert.ok(config.catalog?.[item.id]?.[field]?.trim() || getCatalogBaseTranslation('fr-FR', source),
        `fr-FR: untranslated ${field}: ${source}`);
      checkedFrenchFields++;
    }
  }
}
console.log(JSON.stringify({ ok: true, languages: 4, interfaceKeys: Object.keys(pt).length, checkedCatalogFields: checked, checkedFrenchFields }));
