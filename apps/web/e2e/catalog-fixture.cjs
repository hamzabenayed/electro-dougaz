// Synthetic read-only catalogue for browser tests. Never connects to the shop database.
const { createServer } = require('node:http');
const { randomBytes } = require('node:crypto');
const sessions = new Map();
const category = { id: 'category', name: 'Smartphones', slug: 'smartphones' };
const variants = [
  {
    id: 'variant-black',
    name: 'Noir · 128 Go',
    sku: 'BLACK-128',
    priceMillimes: 800000,
    compareAtPriceMillimes: 1000000,
    stockQuantity: 5,
    lowStockThreshold: 3
  },
  {
    id: 'variant-blue',
    name: 'Bleu · 256 Go',
    sku: 'BLUE-256',
    priceMillimes: 1200000,
    stockQuantity: 3,
    lowStockThreshold: 3
  },
  {
    id: 'variant-sold',
    name: 'Rouge · 256 Go',
    sku: 'RED-256',
    priceMillimes: 1100000,
    stockQuantity: 0,
    lowStockThreshold: 3
  }
];
const product = {
  id: 'fixture-product',
  name: 'Smartphone Démo',
  slug: 'smartphone-demo',
  description: 'Un téléphone de démonstration pour tester toutes les options.',
  status: 'published',
  category,
  variant: variants[0],
  variants,
  images: [
    { id: 'image-one', alt: 'Téléphone face' },
    { id: 'image-two', alt: 'Téléphone dos' }
  ],
  warranty: 'Garantie de démonstration : 1 an.',
  specifications: [
    { label: 'Écran', value: '6,5 pouces' },
    { label: 'Réseau', value: '5G' }
  ]
};
const settings = {
  phone: '',
  whatsapp: '21620000000', // Synthetic; tests inspect links without contacting WhatsApp.
  contactEmail: '',
  address: '',
  openingHours: '',
  deliveryMillimes: 8000,
  deliveryEstimate: '2 à 4 jours ouvrables'
};
createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1:4101');
  // Synthetic authentication for end-to-end cookie/proxy tests; no real account or DB.
  if (url.pathname.startsWith('/api/v1/admin/')) {
    res.setHeader('Content-Type', 'application/json');
    if (url.pathname === '/api/v1/admin/auth/login' && req.method === 'POST') {
      let body = '';
      for await (const chunk of req) body += chunk;
      let input;
      try {
        input = JSON.parse(body);
      } catch {
        input = {};
      }
      if (
        input.email !== 'session@fixture.invalid' ||
        input.password !== 'Fixture-Only-Password!'
      ) {
        res.statusCode = 401;
        return res.end(JSON.stringify({ message: 'Identifiants invalides' }));
      }
      const token = randomBytes(32).toString('base64url');
      const expiresAt = new Date(
        Date.now() + (input.rememberMe ? 30 * 24 : 8) * 3600000
      ).toISOString();
      sessions.set(token, expiresAt);
      return res.end(
        JSON.stringify({ token, expiresAt, user: { role: 'owner', displayName: 'Fixture' } })
      );
    }
    const token = req.headers.authorization?.replace(/^Bearer /, '');
    if (!sessions.has(token) || Date.parse(sessions.get(token)) <= Date.now()) {
      res.statusCode = 401;
      return res.end(JSON.stringify({ message: 'Session expirée' }));
    }
    if (url.pathname === '/api/v1/admin/auth/logout') {
      sessions.delete(token);
      res.statusCode = 204;
      return res.end();
    }
    return res.end(
      JSON.stringify(
        url.pathname.endsWith('/auth/me') ? { role: 'owner', displayName: 'Fixture' } : []
      )
    );
  }
  let data;
  if (url.pathname === '/api/v1/categories')
    data = [
      { ...category, coverSource: 'automatic' },
      { id: 'heating', name: 'Chauffage et chauffe-eau', slug: 'chauffage', coverSource: 'upload' },
      { id: 'bike', name: 'MOTO & Vélo', slug: 'moto-velo' },
      { id: 'tv', name: 'TV & image', slug: 'tv-image', coverSource: 'product' },
      { id: 'appliances', name: 'Électroménager', slug: 'electromenager' }
    ];
  else if (url.pathname === '/api/v1/products/smartphone-demo') data = product;
  else if (url.pathname === '/api/v1/products/slow-accessories-demo')
    data = { ...product, slug: 'slow-accessories-demo' };
  else if (url.pathname === '/api/v1/products/slow-accessories-demo/accessories') {
    res.setHeader('Content-Type', 'application/json');
    setTimeout(
      () => res.end(JSON.stringify([{ ...product, id: 'accessory', name: 'Accessoire différé' }])),
      5000
    );
    return;
  } else if (url.pathname === '/api/v1/products') {
    const q = url.searchParams.get('q')?.toLowerCase();
    const eligible = variants.filter(
      (v) =>
        (!url.searchParams.has('available') || v.stockQuantity > 0) &&
        (!url.searchParams.has('promotion') || v.compareAtPriceMillimes > v.priceMillimes) &&
        (!url.searchParams.has('minPrice') ||
          v.priceMillimes >= Number(url.searchParams.get('minPrice'))) &&
        (!url.searchParams.has('maxPrice') ||
          v.priceMillimes <= Number(url.searchParams.get('maxPrice')))
    );
    data =
      (!q || product.name.toLowerCase().includes(q)) && eligible.length
        ? [{ ...product, variant: eligible[0] }]
        : [];
  } else if (['/api/v1/settings', '/api/v1/orders/options'].includes(url.pathname)) data = settings;
  else {
    res.statusCode = 404;
    data = { message: 'Not found' };
  }
  if (url.pathname === '/api/v1/products' && url.searchParams.get('q') === 'card-showcase') {
    data = variants.map((variant, index) => ({
      ...product,
      id: `card-${index}`,
      name:
        index === 0
          ? 'Smartphone Démo avec écran haute définition et une très longue description du modèle'
          : `Smartphone Démo ${index + 1}`,
      variant,
      variants: [variant]
    }));
  }
  if (
    Array.isArray(data) &&
    url.pathname === '/api/v1/products' &&
    url.searchParams.get('view') === 'summary'
  ) {
    data = data.map((p) => ({
      ...p,
      description: '',
      specifications: [],
      warranty: '',
      variantCount: p.variants.length,
      variants: [],
      images: p.images.slice(0, 1)
    }));
  }
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(data));
}).listen(4101, '127.0.0.1');
