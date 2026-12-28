import { and, eq, sql } from 'drizzle-orm';
import { db } from '../../../db';
import { entries, user as users, workshopCounters } from '../../../db/schema';
import { appOrigin, createInvite } from '../../../lib/invites';
import { createMember, listMembers, setMember } from '../../../lib/members';
import { consumption } from '../../../lib/consumption';
import { checkRepeated, isValidFill } from '../../../lib/fills';
import { hasTank, tankBalance, tankBalances } from '../../../lib/tank';
import { getCurrentUser, json, sameOrigin, type TenantUser } from '../../../lib/session';

export const dynamic = 'force-dynamic';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Rec = Record<string, any>;
type Entry = typeof entries.$inferSelect;

const read = (r: Entry): Rec => ({ ...JSON.parse(r.data), id: r.id, kind: r.kind, created: r.created });
const fail = (message: string, status = 400) => json({ error: message }, status);
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function context() {
  const current = await getCurrentUser();
  if (!current) return { error: fail('Entre na sua conta para continuar.', 401) };
  if (!current.organizationId) return { error: fail('O acesso master usa o painel de empresas.', 403) };
  return { current: current as TenantUser };
}

// Todas as leituras de cadastros e lançamentos ficam restritas à empresa do usuário.
const tenantEntries = (organizationId: string) => db.select().from(entries).where(eq(entries.organizationId, organizationId));

export async function GET(req: Request) {
  try {
    const c = await context();
    if (c.error) return c.error;
    const { current } = c;
    const [rows, counters] = await Promise.all([tenantEntries(current.organizationId), db.select().from(workshopCounters)]);
    const balance = new Map(counters.map((c) => [c.id, c.units]));
    const all = rows.map(read).map((r) => r.kind === 'workshop_part' ? { ...r, balanceUnits: balance.get(`part:${r.id}`) ?? 0 }
      : r.kind === 'workshop_plan' ? { ...r, remainingUnits: balance.get(`plan:${r.id}`) ?? 0 }
      : r);
    const admin = current.role === 'admin' && new URL(req.url).searchParams.get('view') !== 'attendant';
    const lastKm: Record<string, number> = {};
    for (const r of all) if (isValidFill(r) && (lastKm[r.vehicleId] ?? -1) < r.km) lastKm[r.vehicleId] = r.km;
    // O saldo do tanque usa todos os abastecimentos da empresa, inclusive os que o colaborador não vê.
    const tank = tankBalances(all);
    const shared = ['institution', 'vehicle', 'fuel', 'fuel_in', 'workshop_part', 'workshop_in', 'workshop_plan', 'workshop_out', 'workshop_return', 'workshop_order'];
    const data = all
      .filter((r) => r.kind !== 'audit' && r.kind !== 'member' && (admin || shared.includes(r.kind) || (r.kind === 'fill' && r.actorId === current.id)))
      .map((r) => r.kind === 'institution' && !admin ? { id: r.id, kind: r.kind, name: r.name }
        : r.kind === 'vehicle' && !admin ? { id: r.id, kind: r.kind, name: r.name, plate: r.plate, institutionId: r.institutionId, kmPerLiter: r.kmPerLiter, lastKm: lastKm[r.id] }
        : r.kind === 'vehicle' ? { ...r, lastKm: lastKm[r.id] }
        : r.kind === 'fuel' ? hasTank(r, all) ? { ...r, garage: true, tankLiters: tank[r.id] ?? 0 } : { ...r, garage: false }
        : r);
    if (admin) data.push(...(await listMembers([current.organizationId])));
    return json({ data, user: { id: current.id, name: current.name, role: current.role, email: current.email, organization: current.organizationName } });
  } catch {
    return fail('Não foi possível carregar os dados. Tente novamente.', 500);
  }
}

// Resposta para um abastecimento que já está gravado, ou null se ele é novo.
function repeatedResponse(rows: Rec[], id: string, fill: Rec, noOdometer: boolean) {
  const found = checkRepeated(rows, id, fill, noOdometer);
  if (!found) return null;
  const { type, existing: x } = found;
  if (type === 'replay') return json({ ok: true, record: { ...x, tankLiters: x.tank ? tankBalance(rows, x.fuelId) : undefined } });
  const at = new Date(x.created).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' });
  const what = `${x.plate}, ${x.liters.toLocaleString('pt-BR', { maximumFractionDigits: 3 })} L de ${x.fuel}, ${x.km.toLocaleString('pt-BR')} km, abastecido em ${x.date.split('-').reverse().join('/')}, lançado por ${x.attendant || 'outro usuário'} em ${at}`;
  if (type === 'duplicate') return fail(`Abastecimento duplicado: já existe um com o mesmo km e a mesma quantidade (${what}). Nada foi gravado. Se for outro abastecimento, confira o odômetro.`, 409);
  return fail(x.canceled ? `O envio anterior foi gravado e depois cancelado: ${what}. Para lançar de novo, salve outra vez.`
    : `O envio anterior já foi gravado com outros dados: ${what}. Se ele estiver errado, cancele-o. Para lançar este também, salve outra vez.`, 409);
}

async function saveMember(req: Request, current: TenantUser, values: Rec, id?: string) {
  const name = String(values.name ?? '').trim().slice(0, 120);
  const email = String(values.email ?? '').trim().toLowerCase();
  const role = values.role === 'admin' ? 'admin' : 'attendant';
  const active = values.active !== false && values.active !== 'false';
  if (!name) return fail('Informe o nome.');
  if (!EMAIL.test(email)) return fail('Informe um e-mail válido.');
  const [taken] = await db.select({ id: users.id }).from(users).where(eq(users.email, email));
  if (taken && taken.id !== id) return fail('Este e-mail já está cadastrado.');

  if (!id) {
    const userId = await createMember(current.organizationId, name, email, role);
    const link = await createInvite(userId, current.id, appOrigin(req));
    return json({ ok: true, record: { id: userId, kind: 'member' }, invite: link });
  }
  const [existing] = await db.select().from(users).where(and(eq(users.id, id), eq(users.organizationId, current.organizationId)));
  if (!existing) return fail('Registro não encontrado.', 404);
  if (id === current.id && (role !== 'admin' || !active)) return fail('Você não pode remover o próprio acesso de administrador.');
  await setMember(id, { name, email, role, active }, role !== existing.role || active === false);
  const link = values.newInvite === true || values.newInvite === 'true' ? await createInvite(id, current.id, appOrigin(req)) : undefined;
  return json({ ok: true, record: { id, kind: 'member' }, invite: link });
}

export async function POST(req: Request) {
  try {
    if (!sameOrigin(req)) return fail('Origem inválida.', 403);
    const c = await context();
    if (c.error) return c.error;
    const { current } = c;
    const { kind, values = {}, id } = (await req.json()) as { kind: string; values?: Rec; id?: string };
    const admin = current.role === 'admin';
    if (!['institution', 'vehicle', 'person', 'contract', 'fuel', 'fill', 'member'].includes(kind)) return fail('Cadastro inválido.');
    if (!admin && kind !== 'fill') return fail('Somente administradores podem alterar cadastros.', 403);
    if (kind === 'member') return await saveMember(req, current, values, id);

    const all = (await tenantEntries(current.organizationId)).map(read);
    const str = (key: string) => String(values[key] || '').trim().slice(0, 200);
    let v: Rec = {};
    let fillId = '', noOdometer = false;
    const previous = id ? all.find((r) => r.id === id && r.kind === kind) : undefined;
    // Opção de sim ou não do cadastro; uma tela antiga, que não a envia, mantém o que estava gravado.
    const flag = (key: string) => values[key] === undefined || values[key] === '' ? previous?.[key] as boolean | undefined : values[key] === true || values[key] === 'true';
    if (kind === 'fill') {
      if (id) return fail('Abastecimentos não podem ser sobrescritos.');
      const vehicle = all.find((r) => r.id === str('vehicleId') && r.kind === 'vehicle');
      const fuel = all.find((r) => r.id === str('fuelId') && r.kind === 'fuel');
      const institution = all.find((r) => r.id === vehicle?.institutionId && r.kind === 'institution');
      const liters = Number(values.liters), km = Number(values.km), date = str('date');
      if (!vehicle || !fuel || !institution) return fail('Selecione um veículo vinculado a uma instituição e um combustível cadastrado.');
      if (!Number.isFinite(liters) || liters <= 0 || liters > 10000 || !Number.isInteger(km) || km < 0 || km > 9999999) return fail('Confira a quantidade de litros e o odômetro.');
      const today = new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date + 'T12:00:00Z')) || new Date(date + 'T12:00:00Z').toISOString().slice(0, 10) !== date || date > today) return fail('Informe uma data válida, até hoje.');
      // A chave do envio vira o id do registro; telas abertas antes desta versão não mandam a chave.
      fillId = str('requestId') || crypto.randomUUID();
      if (!UUID.test(fillId)) return fail('Envio inválido. Atualize a página e tente novamente.');
      // Antes do odômetro, para o reenvio receber o registro já gravado em vez de um erro de km.
      noOdometer = vehicle.noOdometer === true;
      const repeated = repeatedResponse(all, fillId, { vehicleId: vehicle.id, fuelId: fuel.id, fuel: fuel.name, liters, km, date, actorId: current.id }, noOdometer);
      if (repeated) return repeated;
      const vehicleFills = all.filter((r) => isValidFill(r) && r.vehicleId === vehicle.id).sort((a, b) => a.date.localeCompare(b.date) || a.created.localeCompare(b.created));
      const before = [...vehicleFills].reverse().find((r) => r.date <= date);
      const after = vehicleFills.find((r) => r.date > date);
      if (before && km < before.km) return fail(`O odômetro não pode ser menor que o último registro (${before.km.toLocaleString('pt-BR')} km).`);
      if (after && km > after.km) return fail('O odômetro não pode ser maior que um abastecimento já registrado em data posterior.');
      v = {
        vehicleId: vehicle.id, institutionId: institution.id, plate: vehicle.plate, vehicle: vehicle.name, institution: institution.name,
        fuelId: fuel.id, tank: hasTank(fuel, all), fuel: fuel.name, priceCents: fuel.priceCents, liters, km, date, driver: str('driver'), note: str('note'),
        totalCents: Math.round(liters * fuel.priceCents), actorId: current.id, attendant: current.name,
      };
      // Registra a média do trecho para o controle de consumo; o primeiro abastecimento do veículo não tem trecho.
      const avg = consumption(before?.km, km, liters, vehicle.kmPerLiter);
      if (avg) {
        const { status, ...figures } = avg;
        v = { ...v, previousKm: before!.km, ...figures, consumption: status };
      }
    } else {
      v = { name: str('name') };
      if (!v.name) return fail('Informe o nome.');
      if (kind === 'institution' || kind === 'person') v = { ...v, document: str('document'), contact: str('contact') };
      if (kind === 'vehicle') {
        v = { ...v, plate: str('plate').toUpperCase().replace(/[^A-Z0-9]/g, ''), institutionId: str('institutionId'), kmPerLiter: Math.round(Number(values.kmPerLiter) * 100) / 100, noOdometer: flag('noOdometer') };
        if (!Number.isFinite(v.kmPerLiter) || v.kmPerLiter < 0.5 || v.kmPerLiter > 100) return fail('Informe o consumo esperado do veículo, entre 0,5 e 100 km/L.');
        if (!/^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$/.test(v.plate) || !all.some((r) => r.kind === 'institution' && r.id === v.institutionId)) return fail('Informe uma placa válida e a instituição.');
        if (all.some((r) => r.kind === 'vehicle' && r.plate === v.plate && r.id !== id)) return fail('Esta placa já está cadastrada.');
      }
      if (kind === 'fuel') {
        v.garage = flag('garage');
        v.priceCents = Math.round(Number(values.price) * 100);
        if (!Number.isFinite(v.priceCents) || v.priceCents <= 0 || v.priceCents > 10000) return fail('Informe um preço entre R$ 0,01 e R$ 100,00.');
      }
      if (kind === 'contract') {
        v = { ...v, institutionId: str('institutionId'), personId: str('personId'), vehicleId: str('vehicleId'), start: str('start'), end: str('end'), note: str('note') };
        if (!all.some((r) => r.kind === 'institution' && r.id === v.institutionId)) return fail('Selecione uma instituição.');
        if (v.vehicleId && !all.some((r) => r.kind === 'vehicle' && r.id === v.vehicleId && r.institutionId === v.institutionId)) return fail('O veículo deve pertencer à instituição do contrato.');
        if (v.personId && !all.some((r) => r.kind === 'person' && r.id === v.personId)) return fail('Pessoa inválida.');
        if (!/^\d{4}-\d{2}-\d{2}$/.test(v.start) || !/^\d{4}-\d{2}-\d{2}$/.test(v.end) || v.end < v.start) return fail('Confira as datas de vigência.');
      }
    }
    const now = new Date().toISOString();
    const record = { id: id || fillId || crypto.randomUUID(), kind, data: JSON.stringify(v), created: now, actor: current.id, organizationId: current.organizationId };
    if (id) {
      const old = all.find((r) => r.id === id && r.kind === kind);
      if (!old) return fail('Registro não encontrado.', 404);
      await db.transaction(async (tx) => {
        await tx.update(entries).set({ data: record.data, actor: record.actor }).where(and(eq(entries.id, id), eq(entries.kind, kind), eq(entries.organizationId, current.organizationId)));
        await tx.insert(entries).values({ id: crypto.randomUUID(), kind: 'audit', data: JSON.stringify({ recordId: id, before: old, after: v }), created: now, actor: current.id, organizationId: current.organizationId });
      });
    } else if (kind === 'fill') {
      // Um abastecimento por vez em cada empresa: dois envios simultâneos não passam juntos pela conferência.
      const repeated = await db.transaction(async (tx) => {
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`fill:${current.organizationId}`}))`);
        const rows = (await tx.select().from(entries).where(eq(entries.organizationId, current.organizationId))).map(read);
        const found = repeatedResponse(rows, record.id, v, noOdometer);
        if (!found) await tx.insert(entries).values(record);
        return found;
      });
      if (repeated) return repeated;
    } else {
      await db.insert(entries).values(record);
    }
    // Abastecimento de combustível da garagem desconta do tanque; o saldo resultante permite avisar quando fica negativo.
    if (kind === 'fill') return json({ ok: true, record: { ...read(record), tankLiters: v.tank ? tankBalance([...all, { ...v, kind }], v.fuelId) : undefined } });
    return json({ ok: true, record: read(record) });
  } catch {
    return fail('Não foi possível salvar. Confira os dados e tente novamente.', 500);
  }
}
