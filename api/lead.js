const crypto = require('crypto');
const db = require('./_db');
const cpfApi = require('./_cpf');
const { consulta, basico, detalhes } = require('./_cnpj');
const L = (s, n) => String(s || '').trim().slice(0, n);
const digits = v => String(v || '').replace(/\D/g, '');
const sha = v => crypto.createHash('sha256').update(v).digest('hex');

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!db.configured()) return res.status(500).json({ error: 'db' });
  if (req.method !== 'POST') return res.status(405).json({ error: 'method' });

  let b;
  try { b = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {}); }
  catch (_) { return res.status(400).json({ error: 'invalid' }); }

  if (b.website) return res.status(200).json({ ok: true }); // honeypot
  const q = b.qualificacao && typeof b.qualificacao === 'object' ? b.qualificacao : {};
  const bancos = Array.isArray(b.bancos) ? b.bancos : q.bancos;
  const d = {
    nome: L(b.nome, 120), cpf: L(b.cpf, 14), cnpj: L(b.cnpj, 18), fant: L(b.fant, 120),
    cid: L(b.cid, 80), seg: L(b.seg, 150), m2: L(b.m2, 40), fat: L(b.fat, 40),
    zap: L(b.zap, 16), mail: L(b.mail, 120), quiz: L(b.quiz, 1200),
    bancos: Array.isArray(bancos) ? bancos.slice(0, 3).map(x => L(x, 60)) : [],
    dispositivo: L(b.dispositivo || q.dispositivo, 40), horario: L(b.horario || q.horario, 80)
  };
  d.reuniao_video = b.reuniao_video === 'aceitou' ? 'aceitou' : b.reuniao_video === 'nao_aceitou' ? 'nao_aceitou' : '';
  d.orientacao_telefone = d.reuniao_video === 'nao_aceitou';
  d.qualificacao = { bancos: d.bancos, dispositivo: d.dispositivo, horario: d.horario };

  const cpf = digits(d.cpf), cnpj = digits(d.cnpj);
  if (!b.consent || !d.nome || !cpfApi.valid(d.cpf) || cnpj.length !== 14 ||
      d.zap.replace(/\D/g, '').length < 10 || !d.bancos.length ||
      !d.dispositivo || !d.horario || !d.reuniao_video) {
    return res.status(400).json({ error: 'invalid' });
  }

  try {
    // Confere CNPJ ativo e complementa os dados antes da gravação.
    const j = await consulta(cnpj);
    if (j) {
      if (!basico(j).ativa) return res.status(400).json({ error: 'inativo' });
      d.cnpj_dados = detalhes(j);
    }
    d.cpf_dados = await cpfApi.lookup(d.cpf);

    const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
    d.id = id;
    d.status = 'novo';
    d.created_at = new Date().toISOString();

    // Operação atômica: verifica índices e percorre o histórico antigo do hash
    // "leads" antes de inserir. Assim também encontra fichas antigas sem índice.
    const lua = `
local cpf = ARGV[2]
local cnpj = ARGV[3]
local all = redis.call('HGETALL', KEYS[1])
for i = 2, #all, 2 do
  local ok, lead = pcall(cjson.decode, all[i])
  if ok and type(lead) == 'table' then
    local oldCpf = string.gsub(tostring(lead.cpf or ''), '%D', '')
    local oldCnpj = string.gsub(tostring(lead.cnpj or ''), '%D', '')
    if cpf ~= '' and oldCpf == cpf then return 'duplicate_cpf' end
    if cnpj ~= '' and oldCnpj == cnpj then return 'duplicate_cnpj' end
  end
end
if redis.call('EXISTS', KEYS[2]) == 1 then return 'duplicate_cpf' end
if redis.call('EXISTS', KEYS[3]) == 1 then return 'duplicate_cnpj' end
redis.call('SET', KEYS[2], ARGV[1])
redis.call('SET', KEYS[3], ARGV[1])
redis.call('HSET', KEYS[1], ARGV[4], ARGV[5])
return 'created'
`;
    const result = await db([
      'EVAL', lua, 3, 'leads',
      'coleta:cpf:' + sha(cpf),
      'coleta:cnpj:' + sha(cnpj),
      id, cpf, cnpj, id, JSON.stringify(d)
    ]);

    if (result === 'duplicate_cpf') return res.status(409).json({ error: 'duplicate', field: 'cpf' });
    if (result === 'duplicate_cnpj') return res.status(409).json({ error: 'duplicate', field: 'cnpj' });
    if (result !== 'created') throw new Error('unexpected_db_result');
    return res.status(200).json({ ok: true });
  } catch (e) {
    console.error('lead create failed:', e && e.message ? e.message : 'unknown');
    return res.status(500).json({ error: 'db' });
  }
};
