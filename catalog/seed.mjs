import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';

const run = promisify(execFile);
const store = process.argv[2];
const verifyOnly = process.argv[3] === '--verify';
const refreshImages = process.argv[3] === '--refresh-images';
assert.ok(process.argv[3] === undefined || verifyOnly || refreshImages, 'Unknown catalog operation');
const marker = 'spring-break-sample';
const collectionHandle = 'best-sellers';
const manifest = JSON.parse(await readFile(new URL('./products.json', import.meta.url)));
const images = [];
for (const product of manifest) {
  product.media = [];
  for (const color of product.colors) {
    const bytes = await readFile(new URL(`./images/${product.handle}-${color.toLowerCase()}.jpg`, import.meta.url));
    const digest = createHash('sha256').update(bytes).digest('hex');
    const image = { color, digest, bytes, name: `${product.handle}-${color.toLowerCase()}-${digest.slice(0, 8)}.jpg`,
      alt: `${product.title} in ${color}` };
    product.media.push(image);
    images.push(image);
  }
}

assert.deepEqual(manifest.map(({ colors }) => colors.length), [3, 4, 5, 6, 3, 4]);
assert.equal(new Set(images.map(({ digest }) => digest)).size, 25, 'Expected 25 distinct image files');
if (store === '--check-files') {
  console.log('Six catalog products and 25 distinct image files validated.');
  process.exit(0);
}
assert.match(store || '', /^[a-z0-9-]+\.myshopify\.com$/, 'Pass the development store domain.');

async function graphql(query, variables = {}) {
  const command = ['store', 'execute', '--store', store, '--json', '--no-input', '--version', '2026-10',
    '--query', query, '--variables', JSON.stringify(variables)];
  if (query.startsWith('mutation')) command.push('--allow-mutations');

  let output;
  try {
    ({ stdout: output } = await run('shopify', command, { timeout: 120_000, maxBuffer: 5 * 1024 ** 2 }));
  } catch (error) {
    const messages = error.stdout || error.stderr || error.code;
    // Upload responses can contain signed URLs. Report just the GraphQL/CLI error.
    const failure = String(messages).split('\n').find((line) => line.includes('"error"'));
    throw new Error(`Shopify command failed: ${failure || error.code || 'check CLI authentication'}`);
  }
  const result = JSON.parse(output);
  if (result.errors?.length) throw new Error(result.errors.map(({ message }) => message).join('\n'));
  return result.data;
}

function check(payload) {
  if (payload.userErrors?.length) {
    throw new Error(payload.userErrors.map(({ field, message }) => `${field?.join('.') || 'Shopify'}: ${message}`).join('\n'));
  }
  return payload;
}

const setup = await graphql(`query {
  shop { myshopifyDomain }
  publications(first: 30) { nodes { id name } }
  locations(first: 30) { nodes { id isActive fulfillsOnlineOrders } }
  metafieldDefinitions(ownerType: PRODUCT, first: 10, query: "namespace:custom key:fabric") {
    nodes { namespace key type { name } }
  }
  collectionByHandle(handle: "${collectionHandle}") { id }
}`);
assert.equal(setup.shop.myshopifyDomain, store, 'Connected store differs from the requested store');
const publication = setup.publications.nodes.find(({ name }) => name === 'Online Store');
const location = setup.locations.nodes.find(({ isActive, fulfillsOnlineOrders }) => isActive && fulfillsOnlineOrders);
assert.ok(publication && location, 'An Online Store publication and a location that fulfills online orders are required.');
const fabricDefinition = setup.metafieldDefinitions.nodes.find(({ namespace, key }) => namespace === 'custom' && key === 'fabric');
if (fabricDefinition) assert.equal(fabricDefinition.type.name, 'single_line_text_field');

const productFields = `
  id handle status tags publishedOnPublication(publicationId: $publication)
  fabric: metafield(namespace:"custom", key:"fabric") { value }
  media(first: 30) { nodes { id ... on MediaImage { alt image { url } } } }
  variants(first: 10) {
    nodes {
      id price compareAtPrice inventoryQuantity selectedOptions { name value }
      media(first: 3) { nodes { id ... on MediaImage { alt image { url } } } }
    }
  }
`;

function productsByHandle() {
  const fields = manifest.map(({ handle }, index) =>
    `p${index}: productByIdentifier(identifier:{handle:"${handle}"}) { ${productFields} }`).join('\n');
  return graphql(`query ($publication: ID!) { ${fields} }`, { publication: publication.id });
}

async function stageFiles(missing) {
  const input = missing.map(({ name }) => ({
    filename: name, mimeType: 'image/jpeg', httpMethod: 'POST', resource: 'IMAGE',
  }));
  const staged = await graphql(`mutation ($input: [StagedUploadInput!]!) {
    stagedUploadsCreate(input: $input) { stagedTargets { url resourceUrl parameters { name value } } userErrors { field message } }
  }`, { input });
  const { stagedTargets } = check(staged.stagedUploadsCreate);
  assert.equal(stagedTargets.length, missing.length);

  for (let start = 0; start < missing.length; start += 6) {
    await Promise.all(missing.slice(start, start + 6).map(async ({ name, bytes }, offset) => {
      const target = stagedTargets[start + offset];
      const form = new FormData();
      target.parameters.forEach(({ name: key, value }) => form.append(key, value));
      form.append('file', new Blob([bytes], { type: 'image/jpeg' }), name);
      // Each target points at a temporary object, so a transient connection error
      // can be retried here without creating duplicate Shopify files.
      for (let attempt = 0; attempt < 4; attempt += 1) {
        const response = await fetch(target.url, { method: 'POST', body: form, signal: AbortSignal.timeout(45_000) })
          .catch(() => null);
        if (response?.ok) return;
        if (attempt === 3 || (response && response.status < 500 && response.status !== 429)) {
          throw new Error(`Staging ${name} failed (${response?.status ?? 'network error'}).`);
        }
        await delay(1000 * 2 ** attempt);
      }
    }));
  }

  const response = await graphql(`mutation ($files: [FileCreateInput!]!) {
    fileCreate(files:$files) { files { id alt } userErrors { field message } }
  }`, {
    files: missing.map(({ name, alt }, index) => ({
      alt, filename: name, contentType: 'IMAGE', originalSource: stagedTargets[index].resourceUrl,
      duplicateResolutionMode: 'RAISE_ERROR',
    })),
  });

  const { files } = check(response.fileCreate);
  assert.equal(files.length, missing.length);
  const byAlt = new Map(files.map(({ id, alt }) => [alt, id]));
  missing.forEach((image) => { image.id = byAlt.get(image.alt); });
}

async function prepareFiles(needed) {
  const response = await graphql(`query {
    files(first: 100, query:"filename:spring-break-*") { nodes { id ... on MediaImage { alt image { url } } } }
  }`);
  for (const image of needed) {
    const match = response.files.nodes.find((file) => file.alt === image.alt && file.image?.url &&
      new URL(file.image.url).pathname.endsWith(`/${image.name}`));
    image.id = match?.id;
  }
  const missing = needed.filter(({ id }) => !id);
  if (missing.length) await stageFiles(missing);
  assert.ok(needed.every(({ id }) => id), 'Shopify did not return a file ID for every image.');

  for (let attempt = 0; attempt < 12; attempt += 1) {
    const { nodes } = await graphql(`query ($ids: [ID!]!) {
      nodes(ids:$ids) { ... on MediaImage { fileStatus image { url } } }
    }`, { ids: needed.map(({ id }) => id) });
    assert.ok(nodes.every((node) => node && node.fileStatus !== 'FAILED'), 'An uploaded image failed processing.');
    if (nodes.every(({ fileStatus, image }) => fileStatus === 'READY' && image?.url)) return;
    await delay(2500);
  }
  throw new Error('Some images are still processing. Retry once Shopify has finished processing the files.');
}

function productInput(product) {
  return {
    title: product.title, handle: product.handle, descriptionHtml: `<p>${product.description}</p>`, status: 'ACTIVE',
    tags: [marker, ...(product.tags || [])],
    metafields: [{ namespace: 'custom', key: 'fabric', type: 'single_line_text_field', value: product.fabric }],
    files: product.media.map(({ id }) => ({ id })),
    productOptions: [{ name: 'Color', position: 1, values: product.colors.map((name) => ({ name })) }],
    variants: product.media.map(({ color, id }, index) => ({
      position: index + 1,
      optionValues: [{ optionName: 'Color', name: color }],
      file: { id },
      price: product.regularColors?.includes(color) ? product.compareAtPrice : product.price,
      compareAtPrice: product.regularColors?.includes(color) ? null : product.compareAtPrice,
      sku: `${product.handle}-${color.toLowerCase()}`,
      inventoryPolicy: 'DENY',
      inventoryItem: { tracked: true },
      inventoryQuantities: [{
        locationId: location.id, name: 'available',
        quantity: product.soldOutColors?.includes(color) ? 0 : 18,
      }],
    })),
  };
}

async function publishResources(ids) {
  if (!ids.length) return;
  const result = await graphql(`mutation ($publication: ID!, ${ids.map((_, index) => `$id${index}: ID!`).join(', ')}) {
    ${ids.map((_, index) => `p${index}: publishablePublish(id: $id${index}, input: [{publicationId:$publication}]) {
      userErrors { field message }
    }`).join('\n')}
  }`, { publication: publication.id, ...Object.fromEntries(ids.map((id, index) => [`id${index}`, id])) });
  Object.values(result).forEach(check);
}

async function collectionProducts() {
  return (await graphql(`query ($publication: ID!) {
    collectionByHandle(handle:"${collectionHandle}") {
      id title publishedOnPublication(publicationId:$publication) products(first:250) { nodes { id handle } }
    }
  }`, { publication: publication.id })).collectionByHandle;
}

async function updateFileReferences(files) {
  if (!files.length) return;
  const response = await graphql(`mutation ($files:[FileUpdateInput!]!) {
    fileUpdate(files:$files) { userErrors { field message } }
  }`, { files });
  check(response.fileUpdate);
}

// Attach replacements first. Keep old files in Shopify Files for rollback and
// never detach a merchant-uploaded photo or change a variant's other fields.
async function refreshFixtureImages(products) {
  const assignments = manifest.map((fixture, index) => {
    const product = products[index];
    assert.ok(product && product.handle === fixture.handle, `Missing sample: ${fixture.handle}`);
    assert.equal(product.variants.nodes.length, fixture.media.length);
    return fixture.media.map((photo) => {
      const variant = product.variants.nodes.find(({ selectedOptions }) =>
        selectedOptions.length === 1 && selectedOptions[0].name === 'Color' && selectedOptions[0].value === photo.color);
      assert.ok(variant, `Missing sample color: ${photo.alt}`);
      const prefix = `${fixture.handle}-${photo.color.toLowerCase()}-`;
      const gallery = product.media.nodes.filter((media) => {
        if (!media.image?.url || media.alt !== photo.alt) return false;
        const filename = new URL(media.image.url).pathname.split('/').pop();
        return filename.startsWith(prefix) && /^[a-f0-9]{8}\.jpg$/.test(filename.slice(prefix.length));
      });
      assert.ok(variant.media.nodes.length && variant.media.nodes.every(({ id }) => gallery.some((m) => m.id === id)),
        `Unexpected media on ${photo.alt}. Check the product before refreshing.`);
      return { product, variant, photo, gallery };
    });
  });

  await prepareFiles(images);
  const links = assignments.flat();
  await updateFileReferences(links.filter(({ gallery, photo }) => !gallery.some(({ id }) => id === photo.id))
    .map(({ product, photo }) => ({ id: photo.id, referencesToAdd: [product.id] })));

  for (const group of assignments) {
    const variants = group.filter(({ photo, variant }) => !variant.media.nodes.some(({ id }) => id === photo.id))
      .map(({ photo, variant }) => ({ id: variant.id, mediaId: photo.id }));
    if (!variants.length) continue;
    const product = group[0].product;
    const response = await graphql(`mutation ($product:ID!, $variants:[ProductVariantsBulkInput!]!) {
      productVariantsBulkUpdate(productId:$product, variants:$variants) { userErrors { field message } }
    }`, { product: product.id, variants });
    check(response.productVariantsBulkUpdate);
    console.log(`Updated ${variants.length} images on ${product.handle}.`);
  }

  const current = Object.values(await productsByHandle()).flatMap((product) => product.variants.nodes);
  for (const { photo, variant } of links) {
    const updated = current.find(({ id }) => id === variant.id);
    assert.ok(updated?.media.nodes.some(({ id }) => id === photo.id), `Waiting for ${photo.alt}. Retry the refresh.`);
  }
  await updateFileReferences(links.flatMap(({ gallery, photo, product }) => gallery
    .filter(({ id }) => id !== photo.id)
    .map(({ id }) => ({ id, referencesToRemove: [product.id] }))));
}

let existing = Object.values(await productsByHandle());
for (const product of existing.filter(Boolean)) {
  assert.ok(product.tags.includes(marker), `Product handle is already taken: ${product.handle}`);
}

if (refreshImages) {
  await refreshFixtureImages(existing);
  existing = Object.values(await productsByHandle());
} else if (!verifyOnly) {
  if (!fabricDefinition) {
    const result = await graphql(`mutation {
      metafieldDefinitionCreate(definition:{name:"Fabric", namespace:"custom", key:"fabric",
        ownerType:PRODUCT, type:"single_line_text_field"}) {
        createdDefinition { id } userErrors { field message }
      }
    }`);
    check(result.metafieldDefinitionCreate);
  }

  const missing = manifest.filter((_, index) => !existing[index]);
  if (missing.length) {
    console.log(`Preparing ${missing.reduce((total, product) => total + product.colors.length, 0)} Shopify images.`);
    await prepareFiles(missing.flatMap(({ media }) => media));
    const fields = missing.map((_, index) =>
      `p${index}: productSet(identifier: $handle${index}, input: $input${index}, synchronous: true) {
        product { id handle } userErrors { field message }
      }`).join('\n');
    const variables = {};
    missing.forEach((product, index) => {
      variables[`input${index}`] = productInput(product);
      variables[`handle${index}`] = { handle: product.handle };
    });
    const params = missing.map((_, i) => `$input${i}: ProductSetInput!, $handle${i}: ProductSetIdentifiers!`).join(', ');
    const result = await graphql(`mutation (${params}) { ${fields} }`, variables);
    Object.values(result).forEach(check);
    existing = Object.values(await productsByHandle());
  }

  const productIds = existing.map(({ id }) => id);
  let collection = setup.collectionByHandle;
  if (!collection) {
    const result = await graphql(`mutation ($ids: [ID!]!) {
      collectionCreate(input: {title:"Best sellers", handle:"${collectionHandle}", products:$ids}) {
        collection { id } userErrors { field message }
      }
    }`, { ids: productIds });
    collection = check(result.collectionCreate).collection;
  } else {
    const current = await collectionProducts();
    const toAdd = productIds.filter((id) => !current.products.nodes.some((product) => product.id === id));
    if (toAdd.length) {
      const result = await graphql(`mutation ($id: ID!, $ids: [ID!]!) {
        collectionAddProducts(id:$id, productIds:$ids) { userErrors { field message } }
      }`, { id: collection.id, ids: toAdd });
      check(result.collectionAddProducts);
    }
  }
  await publishResources([collection.id, ...existing.filter((product) => !product.publishedOnPublication).map(({ id }) => id)]);
  existing = Object.values(await productsByHandle());
}

const collection = await collectionProducts();
assert.ok(collection?.publishedOnPublication, 'Best sellers is missing or unpublished.');
const assignedImages = new Set();
for (const [index, fixture] of manifest.entries()) {
  const product = existing[index];
  assert.ok(product, `Missing product: ${fixture.title}`);
  assert.ok(collection.products.nodes.some(({ id }) => product.id === id), `${fixture.title} is absent from Best sellers.`);
  assert.equal(product.status, 'ACTIVE');
  assert.ok(product.publishedOnPublication, `${fixture.title} is unpublished.`);
  assert.equal(product.fabric?.value, fixture.fabric);
  assert.deepEqual(product.tags.filter((tag) => tag !== marker).sort(), [...(fixture.tags || [])].sort());
  assert.equal(product.variants.nodes.length, fixture.colors.length);

  for (const { color, alt, name } of fixture.media) {
    const variant = product.variants.nodes.find(({ selectedOptions }) =>
      selectedOptions.some((option) => option.name === 'Color' && option.value === color));
    assert.ok(variant, `Missing variant: ${fixture.title}, ${color}`);
    const image = variant.media.nodes[0];
    assert.ok(image?.alt === alt && image.image?.url && new URL(image.image.url).pathname.endsWith(`/${name}`),
      `Incorrect image for ${fixture.title}, ${color}`);
    assignedImages.add(image.id);
    const regular = fixture.regularColors?.includes(color);
    assert.equal(Number(variant.price), Number(regular ? fixture.compareAtPrice : fixture.price));
    assert.equal(Number(variant.compareAtPrice), Number(regular ? null : fixture.compareAtPrice || null));
    if (fixture.soldOutColors?.includes(color)) assert.equal(variant.inventoryQuantity, 0);
    else assert.ok(variant.inventoryQuantity > 0, `${fixture.title}, ${color} has no inventory`);
  }
  console.log(`Verified ${fixture.title}: ${fixture.colors.length} color images, fabric, pricing, inventory, and publication.`);
}
assert.equal(assignedImages.size, 25, 'Expected a distinct Shopify image for each color.');
console.log('Verified all 25 variant-to-image mappings in the published Best sellers collection.');
