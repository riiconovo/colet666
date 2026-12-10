const db = require('./_db');
const { findDuplicate, digits } = require('./_duplicate');
module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'method' });
  if (!db.configured()) return res.status(500).json({ error: 'db' });
  try {
    const b = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const cpf = digits(b.cpf), cnpj = digits(b.cnpj);
    if (cpf.length !== 11 || cnpj.length !== 14) return res.status(400).json({ error: 'invalid' });
    const duplicate = await findDuplicate(cpf, cnpj);
    return res.status(200).json({ duplicate: !!duplicate, field: duplicate || null });
  } catch (_) { return res.status(500).json({ error: 'db' }); }
};
