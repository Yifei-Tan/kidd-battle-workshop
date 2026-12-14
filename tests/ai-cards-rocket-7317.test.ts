import { test, expect } from 'vitest';
import { applyAction, legalActions, projectGame } from '../shared/engine';
import { maxHp, hasEnergy } from '../shared/card-rules';
import { validateCustomDeck } from '../shared/custom-deck';
import { card, pokemon, fixture, choose } from './helpers';
import type { Game, Action } from '../shared/types';

const spider = 'ai-CSV10C-018', web = 'ai-CSV10C-019', factory = 'ai-CSV10C-220';
const mewtwo = 'ai-CSV10C-085', mirror = 'ai-CSV10C-086', sneasel = 'ai-CSV10C-136';
const belt = 'ai-CSV7C-189', mimic = 'ai-CSV10C-095', bird = 'ai-CSV10C-052';
const special = 'ai-CSV10C-222', receiver = 'ai-CSV10C-199', lance = 'ai-CSV10C-213';
const clefairy = 'ai-CSV10C-082', charm = 'ai-CSV1C-118', vessel = 'ai-CSV6C-115';
const athena = 'ai-CSV10C-209', apollo = 'ai-CSV10C-210', boss = 'ai-CSV10C-211';
const act = (g: Game, action: Action) => applyAction(g, 0, action);
const hit = (g: Game, index = 0) => act(g, {type:'attack', index});
const play = (g: Game, id: string) => act(g, {type:'trainer', card:g.players[0].hand.find(c => c.def === id)!.uid});
function field(id: string, ...energies: string[]) {
  const g = fixture();
  g.players[0].active = pokemon(id, energies);
  return g;
}
function equip(g: Game, id: string) {
  g.players[0].hand.push(card(id));
  return choose(play(g, id), [g.players[0].active!.uid]);
}

test('猛撞需要草能量，同时造成反伤', () => {
  const g = field(spider, 'PSY');
  expect(() => hit(g)).toThrow();
  g.players[0].active!.energy = [card('GRA')];
  const r = hit(g);
  expect(r.players[0].active!.damage).toBe(10);
  expect(r.players[1].active!.damage).toBe(30);
});

test('操陷蛛进化、充能和火箭突进', () => {
  let g = field(spider, 'PSY');
  const p = g.players[0], evolution = card(web), grass = card('GRA'), bad = card(special);
  p.hand = [evolution];
  p.bench = [pokemon(bird), pokemon('025')];
  p.discard = [grass, bad, card('PSY')];
  const target = p.active!.uid;
  expect(() => act(g, {type:'evolve', card:evolution.uid, target:p.bench[1].uid})).toThrow();
  g = act(g, {type:'evolve', card:evolution.uid, target});
  const ability = {type:'ability' as const, target};
  g = act(g, ability);
  expect(() => choose(g, [bad.uid])).toThrow();
  expect(() => choose(g, [])).toThrow();
  g = choose(g, [grass.uid]);
  expect(g.players[0].active!.energy).toContainEqual(grass);
  expect(g.players[0].attached).toBe(false);
  expect(() => act(g, ability)).toThrow();
  expect(hit(g).players[1].active!.damage).toBe(60);
});

test('力量抑制者限制所有招式，擦除球按能量卡张数计算', () => {
  let g = field(mewtwo, special, 'GRA');
  const p = g.players[0];
  p.bench = [pokemon(spider, [special]), pokemon(bird, ['WAT']), pokemon('025', ['PSY'])];
  expect(() => hit(g)).toThrow();
  expect(legalActions(g, 0).some(a => a.type === 'attack')).toBe(false);
  p.bench.push(pokemon(mirror));
  const ids = p.bench.flatMap(m => m.energy.map(c => c.uid));
  g = hit(g);
  expect(() => choose(g, ids)).toThrow();
  expect(() => choose(g, [p.active!.energy[0].uid])).toThrow();
  expect(choose(g, []).players[1].active!.damage).toBe(160);
  expect(choose(g, [ids[0]]).players[1].active!.damage).toBe(220);
  const r = choose(g, ids.slice(0, 2));
  expect(r.players[1].active!.damage).toBe(280);
  expect(r.players[0].discard.map(c => c.uid)).toEqual(ids.slice(0, 2));
  expect(r.players[0].active!.energy).toHaveLength(2);
});

test('火箭镜面只能从己方火箭队备战转移指示物，鲁莽头击另需一个能量', () => {
  const g = field(mirror, special);
  const source = pokemon(spider), other = pokemon('025');
  source.damage = 40;
  other.damage = 20;
  g.players[0].bench = [source, other];
  expect(() => hit(g, 1)).toThrow();
  const q = hit(g);
  expect(() => choose(q, [other.uid])).toThrow();
  const r = choose(q, [source.uid]);
  expect(r.players[0].bench[0].damage).toBe(0);
  expect(r.players[1].active!.damage).toBe(40);
  expect(r.players[1].active!.attackDamageTurn).toBeUndefined();
  g.players[0].active!.energy.push(card('GRA'));
  expect(hit(g, 1).players[1].active!.damage).toBe(70);
});

test('火箭队能量限制附着对象，提供两个超恶能量并可支付撤退', () => {
  let g = field(mirror);
  const e = card(special), b = pokemon('025');
  g.players[0].hand = [e];
  g.players[0].bench = [b];
  const attach = {type:'attach' as const, card:e.uid, target:b.uid};
  expect(() => act(g, attach)).toThrow();
  expect(legalActions(g, 0)).not.toContainEqual(attach);
  g = act(g, {...attach, target:g.players[0].active!.uid});
  expect(hasEnergy(g.players[0].active!, ['5','7'])).toBe(true);
  expect(hasEnergy(g.players[0].active!, ['5','7','11'])).toBe(false);
  g = choose(act(g, {type:'retreat'}), [e.uid]);
  g = choose(g, [b.uid]);
  expect(g.players[0].discard).toContainEqual(e);
  expect(g.players[0].active!.uid).toBe(b.uid);
  const invalid = card(special);
  g.players[0].active!.energy.push(invalid);
  g = act(g, {type:'end'});
  expect(g.players[0].discard).toContainEqual(invalid);
  expect(g.players[0].active!.energy).toHaveLength(0);
});

test('狃拉抓与暗算分别计算战斗伤害和备战伤害', () => {
  const g = field(sneasel, '30-DAR');
  const target = pokemon(mewtwo), tera = pokemon('012');
  target.damage = 30;
  tera.damage = 20;
  g.players[1].bench = [target, tera];
  expect(hit(g).players[1].active!.damage).toBe(20);
  expect(() => hit(g, 1)).toThrow();
  g.players[0].active!.energy = [card(special)];
  const q = hit(g, 1);
  expect(() => choose(q, [g.players[1].active!.uid])).toThrow();
  expect(choose(q, [tera.uid]).players[1].bench[1].damage).toBe(20);
  const r = choose(q, [target.uid]);
  expect(r.players[1].bench[0].damage).toBe(90);
  expect(r.players[1].active!.damage).toBe(0);
});

test('谜拟宝石仅复制太晶战斗宝可梦的招式，保留后续选择和自身属性', () => {
  const g = field(mimic, special);
  g.players[1].active = pokemon('019');
  expect(() => hit(g)).toThrow();
  g.players[1].active = pokemon('m2b-007');
  const b = pokemon('019');
  g.players[1].bench = [b];
  const q = hit(g);
  expect(() => choose(q, ['2'])).toThrow();
  const copied = choose(q, ['1']);
  expect(copied.players[1].active!.damage).toBe(200);
  expect(choose(copied, Array(6).fill(b.uid)).players[1].bench[0].damage).toBe(60);
  g.players[0].bench = [pokemon(spider)];
  g.players[0].active!.energy = [];
  expect(act(g, {type:'retreat'}).pending!.effect).toBe('switch');
});

test('抵抗之幕防止招式效果，保留伤害和先前状态，暗之冰霜检查专属能量', () => {
  const g = field(bird, special);
  expect(() => hit(g)).toThrow();
  g.players[0].active!.energy.push(card('WAT'));
  expect(hit(g).players[1].active!.damage).toBe(120);
  g.players[0].active!.energy = ['WAT','PSY','PSY'].map(card);
  expect(hit(g).players[1].active!.damage).toBe(60);
  const h = field('ai-CSV8C-067', 'PSY');
  h.players[1].active = pokemon(mewtwo);
  h.players[1].active!.conditions = ['poison'];
  h.players[1].bench = [pokemon(bird)];
  const r = hit(h);
  expect(r.players[1].active!.trappedTurn).toBeUndefined();
  expect(r.players[1].active!.damage).toBe(30);
  expect(r.players[1].active!.conditions).toContain('poison');
  h.players[1].active = pokemon(web);
  expect(hit(h).players[1].active!.trappedTurn).toBe(4);
});

test('抵抗之幕同时处理批量分配和单个指示物', () => {
  const g = field('m2b-007', 'FIR', 'PSY');
  const protectedMon = pokemon(spider), evolved = pokemon(web);
  g.players[1].bench = [pokemon(bird), protectedMon, evolved];
  const q = hit(g, 1);
  expect(choose(q, [protectedMon.uid]).players[1].bench[1].damage).toBe(0);
  const r = choose(q, [protectedMon.uid, protectedMon.uid, ...Array(4).fill(evolved.uid)]);
  expect(r.players[1].bench[1].damage).toBe(0);
  expect(r.players[1].bench[2].damage).toBe(40);
});

test('妖精领域改变龙弱点，满月回旋曲计算双方备战', () => {
  const g = field(clefairy, 'PSY');
  expect(() => hit(g)).toThrow();
  g.players[0].active!.energy.push(card('GRA'));
  g.players[0].bench = [pokemon(spider)];
  g.players[1].bench = [pokemon('025'), pokemon('021')];
  expect(hit(g).players[1].active!.damage).toBe(160);
  g.players[0].active = pokemon(mirror, [special, 'GRA']);
  g.players[0].bench = [pokemon(clefairy)];
  expect(hit(g, 1).players[1].active!.damage).toBe(140);
  g.players[0].bench = [];
  expect(hit(g, 1).players[1].active!.damage).toBe(70);
});

test('极限腰带仅对战斗场ex增伤，阻碍之塔使其失效，限制ACE SPEC', () => {
  const g = equip(field(spider, 'GRA'), belt);
  expect(hit(g).players[1].active!.damage).toBe(80);
  g.players[0].hand = [card(belt)];
  expect(() => play(g, belt)).toThrow();
  g.stadium = {owner:1, card:card('kx-CSV8C-203')};
  expect(hit(g).players[1].active!.damage).toBe(30);
  delete g.stadium;
  g.players[1].active = pokemon('019');
  expect(hit(g).players[1].active!.damage).toBe(30);
  expect(() => validateCustomDeck({name:'限制', cards:[[belt,1],['m2a-021',1],[spider,1],['GRA',57]]})).toThrow(/ACE SPEC/);
});

test('勇气护符只增加基础HP，失效后立即判定昏厥', () => {
  let g = equip(field(spider), charm);
  expect(maxHp(g.players[0].active!, g)).toBe(100);
  g.players[0].hand = [card(charm)];
  expect(() => play(g, charm)).toThrow();
  g.players[0].active!.damage = 60;
  g.players[0].bench = [pokemon(bird)];
  g.players[0].hand = [card('kx-CSV8C-203')];
  g = play(g, 'kx-CSV8C-203');
  expect(g.players[0].active).toBeNull();
  expect(g.players[0].discard.some(c => c.def === charm)).toBe(true);
  const h = equip(field(web), charm);
  expect(maxHp(h.players[0].active!, h)).toBe(130);
});

test('接收器检索、展示和洗牌，不泄露候选项', () => {
  const g = fixture(), p = g.players[0];
  p.hand = [card(receiver)];
  const good = card('kx-CSV10C-212'), bad = card('053');
  p.deck = [good, bad, card(spider), card(factory)];
  const q = play(g, receiver);
  expect(projectGame(q, 1).pending).toBeNull();
  expect(projectGame(q, 1).players[0].hand).toEqual([]);
  expect(() => choose(q, [bad.uid])).toThrow();
  const r = choose(q, [good.uid]);
  expect(r.players[0].hand).toEqual([good]);
  expect(r.log.some(l => l.includes('展示：火箭队的拉姆达'))).toBe(true);
  expect(r.randomLog.length).toBeGreaterThan(q.randomLog.length);
  p.itemLockTurn = g.turnNo;
  expect(() => play(g, receiver)).toThrow();
});

test('兰斯允许先攻首回合，工厂记录本回合支援者并限制使用次数', () => {
  let g = field(spider);
  const p = g.players[0];
  g.turnNo = 1;
  p.turns = 1;
  p.hand = [card(lance),card(factory),card(athena),card(lance)];
  const basics = [spider,bird,mewtwo,mirror].map(card), evo = card(web);
  p.deck = [...basics,evo,card('GRA'),card('PSY')];
  expect(() => play(g, athena)).toThrow();
  expect(() => act(play(g, factory), {type:'stadium'})).toThrow();
  g = play(g, lance);
  expect(() => choose(g, [evo.uid])).toThrow();
  expect(() => choose(g, basics.map(c => c.uid))).toThrow();
  g = choose(g, basics.slice(0,3).map(c => c.uid));
  expect(g.players[0].hand).toHaveLength(6);
  expect(() => play(g, lance)).toThrow();
  g = play(g, factory);
  expect(legalActions(g, 0)).toContainEqual({type:'stadium'});
  const before = g.players[0].hand.length;
  g = act(g, {type:'stadium'});
  expect(g.players[0].hand).toHaveLength(before + 2);
  expect(() => act(g, {type:'stadium'})).toThrow();
  g = act(g, {type:'end'});
  expect(() => applyAction(g, 1, {type:'stadium'})).toThrow();
});

test('工厂识别已有的火箭队支援者，双方各自使用', () => {
  let g = fixture();
  g.players[0].hand = [card(factory)];
  g = act(play(g, factory), {type:'end'});
  const c = card('kx-CSV10C-212');
  g.players[1].hand = [c];
  g = choose(applyAction(g, 1, {type:'trainer',card:c.uid}), []);
  g = applyAction(g, 1, {type:'stadium'});
  expect(g.players[1].hand).toHaveLength(2);
  expect(() => applyAction(g, 1, {type:'stadium'})).toThrow();
});

test('大地容器先支付一张，再选择最多两张基本能量', () => {
  const g = fixture(), p = g.players[0];
  p.hand = [card(vessel)];
  expect(() => play(g, vessel)).toThrow();
  const cost = card(spider), bad = card(special), good = [card('GRA'),card('PSY')];
  p.hand.push(cost);
  p.deck = [bad,...good,card('WAT')];
  const q = play(g, vessel);
  expect(() => choose(q, [])).toThrow();
  const search = choose(q,[cost.uid]);
  expect(search.players[0].discard).toContainEqual(cost);
  expect(() => choose(search,[bad.uid])).toThrow();
  expect(() => choose(search,search.pending!.options.map(o => o.id))).toThrow();
  const r = choose(search, good.map(c => c.uid));
  expect(r.players[0].hand).toEqual(good);
  expect(r.log.some(l => l.includes('展示：基本草能量、基本超能量'))).toBe(true);
});

test('雅典娜按己方全场决定手牌上限', () => {
  const g = field(spider), p = g.players[0];
  p.hand = [card(athena),card('GRA')];
  p.bench = [pokemon(web)];
  expect(play(g, athena).players[0].hand).toHaveLength(8);
  p.bench.push(pokemon(clefairy));
  expect(play(g, athena).players[0].hand).toHaveLength(5);
  p.hand.push(...Array.from({length:4}, () => card('PSY')));
  expect(() => play(g, athena)).toThrow();
});

test('阿波罗需要上一个对手回合的火箭队昏厥，双方洗回后分别抽5和3', () => {
  let g = field(spider);
  g.players[0].hand = [card(apollo),card('GRA')];
  g.players[0].lastKnockoutTurn = g.turnNo - 1;
  expect(() => play(g, apollo)).toThrow();
  const replacement = pokemon(bird);
  g.players[0].bench = [replacement];
  g.players[1].hand = [card('WAT')];
  g = act(g, {type:'end'});
  g = applyAction(g, 1, {type:'attack',index:0});
  g = choose(g, ['0']);
  g = choose(g, [replacement.uid]);
  expect(g.turn).toBe(0);
  const before = g.randomLog.length;
  const r = play(g, apollo);
  expect(r.players[0].hand).toHaveLength(5);
  expect(r.players[1].hand).toHaveLength(3);
  expect(r.randomLog.length).toBeGreaterThan(before);
  expect(r.players[0].discard.some(c => c.def === apollo)).toBe(true);
  g = act(g, {type:'end'});
  g = applyAction(g, 1, {type:'end'});
  expect(() => play(g, apollo)).toThrow();
});

test('坂木先交换己方火箭队，再由使用者指定对方备战', () => {
  let g = field(spider);
  const p = g.players[0], own = pokemon(bird), bad = pokemon('025'), enemy = pokemon('021');
  p.hand = [card(boss)];
  p.bench = [bad];
  g.players[1].bench = [enemy];
  expect(() => play(g, boss)).toThrow();
  p.bench.push(own);
  p.active!.conditions = ['poison'];
  g = play(g, boss);
  expect(() => choose(g,[bad.uid])).toThrow();
  g = choose(g,[own.uid]);
  expect(g.players[0].active!.uid).toBe(own.uid);
  expect(g.players[0].bench.at(-1)!.conditions).toEqual([]);
  expect(g.pending!.player).toBe(0);
  expect(() => choose(g,[own.uid])).toThrow();
  g = choose(g,[enemy.uid]);
  expect(g.players[1].active!.uid).toBe(enemy.uid);
  expect(g.players[0].supporter).toBe(true);
});
