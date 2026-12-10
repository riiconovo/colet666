const db = require('./_db');
const digits = (v) => String(v || '').replace(/\D/g, '');

// Consulta todo o histórico existente, inclusive fichas antigas sem índices.
async function findDuplicate(cpf, cnpj) {
  const flat = (await db(['HGETALL', 'leads'])) || [];
  const cpfN = digits(cpf), cnpjN = digits(cnpj);
  for (let i = 1; i < flat.length; i += 2) {
    try {
      const lead = JSON.parse(flat[i]);
      if (cpfN && digits(lead.cpf) === cpfN) return 'cpf';
      if (cnpjN && digits(lead.cnpj) === cnpjN) return 'cnpj';
    } catch (_) {}
  }
  return '';
}
module.exports = { findDuplicate, digits };
