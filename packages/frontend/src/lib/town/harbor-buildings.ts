import { buildRiverVenue, buildVenueSkyline } from './river-venue-models.js';
import { isRiverVenue, type RiverVenue } from './architecture-catalog.js';
import * as T from 'three';
import { createModelWorkshop, type ModelTools, type Pigment } from './model-workshop.js';
import { arch, around, chimneypot, foundation, maxStairRise, roof, storey, tileCourses, type WindowStyle } from './architectural-parts.js';
import * as landmarks from './harbor-landmarks.js';
import type { Gouache } from './gouache.js';
import type { Site } from './painted-coast.js';
import type { RiverDistrict } from './river-neighborhoods.js';
type Street = 'houses' | 'steps' | 'terraces' | 'crescent' | 'apartments';
type Building = Exclude<Site['kind'], 'pines' | 'towers' | 'wharf'>;
const streetColors: readonly Pigment[] = ['plaster', 'chalk', 'sage', 'ochre', 'oxblood'];
const districtColors:Record<RiverDistrict,readonly number[]>={
  residential:[0,1,3],gardens:[2,2,1],exchange:[3,4,3],works:[4,4,0],civic:[1,1,0]
};
const floorHeight = 1.46;
const upperWindows: Record<Street, readonly [WindowStyle, WindowStyle]> = {
  houses: ['sash', 'oriel'],
  steps: ['fanlight', 'sash'],
  terraces: ['french', 'oriel'],
  crescent: ['paired', 'french'],
  apartments: ['paired', 'oriel']
};

function stair(p: ModelTools, rise: number) {
  const count = Math.ceil(rise / maxStairRise);
  const going = .20, half = .50, start = 1.93;
  const edge = start + count * going;
  const bottom = -rise - 3;
  p.entrance(.75, .105 - rise, edge);
  for (let i = 0; i < count; i++) {
    const top = .105 - rise * (i + 1) / count;
    const z = start + (i + .5) * going;
    p.box('stone', .75, (bottom + top) / 2, z, 1.08, top - bottom, going);
    p.box('lintel', .75, top - .0225, z + going * .36, 1.10, .045, .065);
  }
  for (const x of [.75 - half, .75 + half]) {
    const first = p.vec(x, .68, start), last = p.vec(x, .68 - rise, edge);
    p.rod('iron', first, last, .025);
    for (const t of [0, .5, 1]) {
      const point = first.clone().lerp(last, t);
      p.box('iron', x, point.y - .35, point.z, .046, .70, .046);
    }
  }
}

function plantedTerrace(p: ModelTools) {
  p.box('slate', 0, .075, 0, 3.18, .15, 3.26);
  for (const x of [-1.48, 1.48]) {
    p.box('stone', x, .27, 0, .13, .38, 3.18);
    for (const z of [-1.26, 1.26])
      p.box('wood', x * .86, .91, z, .11, 1.65, .11);
  }
  for (const x of [-1.27, 1.27])
    p.box('wood', x, 1.69, 0, .13, .15, 3.03);
  for (let i = 0; i < 7; i++)
    p.box('wood', 0, 1.77, (i - 3) * .45, 3.03, .11, .11);
  for (const z of [-1.22, -.78, .90]) {
    p.box('clay', -1.07, .31, z, .42, .30, .40);
    for (let i = 0; i < 4; i++) {
      const x = -1.07 + Math.sin(i * 2.4) * .16, v = z + Math.cos(i * 2.4) * .11;
      p.rod('wood', p.vec(-1.07, .46, z), p.vec(x, .83, v), .031);
      p.orb('foliage', x, .75 + i * .045, v, .18);
    }
  }
}

function mansard(p: ModelTools, w: number, d: number) {
  const a = w / 2, b = d / 2;
  const corners = [[-a, -b], [a, -b], [a, b], [-a, b]];
  for (let i = 0; i < 4; i++) {
    const [x, z] = corners[i]!, [u, v] = corners[(i + 1) % 4]!;
    const lo = p.vec(x!, 0, z!), hi = p.vec(x! * .75, .94, z! * .69);
    const end = p.vec(u!, 0, v!), cap = p.vec(u! * .75, .94, v! * .69);
    const shape = new T.BufferGeometry().setFromPoints([lo, hi, end, end, hi, cap, lo, end, hi, end, cap, hi]);
    shape.computeVertexNormals();
    p.place(shape, 'zinc', new T.Matrix4());
    shape.dispose();
  }
  roof(p, w * .76, d * .70, .94, .28, 'slate');
  around(p, w, d, (span, side) => {
    const centers = side % 2 ? [0] : [-span * .23, span * .23];
    for (const x of centers) {
      if (side % 2 === 1) {
        const cheek = new T.Shape();
        cheek.moveTo(-.35, 0);
        cheek.lineTo(.35, 0);
        cheek.lineTo(.35, .38);
        cheek.absarc(0, .38, .35, 0, Math.PI, false);
        cheek.closePath();
        p.relief('chalk', cheek, .35, x, .075, -.27);
        const surround = new T.Shape();
        surround.absarc(0, 0, .258, 0, Math.PI * 2, false);
        const eye = new T.Path();
        eye.absarc(0, 0, .189, 0, Math.PI * 2, true);
        surround.holes.push(eye);
        p.relief('copper', surround, .081, x, .465, .081);
        const pane = new T.Shape();
        pane.absarc(0, 0, .19, 0, Math.PI * 2, false);
        p.relief('glass', pane, .016, x, .465, .083);
        p.box('gold', x, .465, .109, .377, .028, .027);
        p.box('gold', x, .465, .109, .028, .377, .027);
        continue;
      }
      p.box('chalk', x, .42, -.14, .59, .70, .38);
      p.box('glass', x, .41, .067, .38, .45, .046);
      p.box('wood', x, .41, .099, .036, .46, .036);
      p.box('copper', x, .77, -.14, .72, .10, .51);
    }
  });
}

export function createHarborBuildings(paint?: Gouache,clockHour?:T.IUniform<number>,wind?:T.IUniform<number>) {
  const workshop = createModelWorkshop(3.0, 3.15, paint,true,clockHour,wind);
  const templates = new Map<string, T.Group>();
  function part(key: string, make: (p: ModelTools) => void) {
    let source = templates.get(key);
    if (!source) {
      source = workshop.module(make);
      templates.set(key, source);
    }
    return source.clone();
  }
  function add(g: T.Group, mesh: T.Group, x = 0, y = 0, z = 0, turn = 0) {
    mesh.position.set(x, y, z);
    mesh.rotation.y = turn;
    g.add(mesh);
  }
  function dwelling(kind: Street, floors: number, colorIndex: number, windowSeed: number, additions=0, rise=0) {
    const g = new T.Group(), color = streetColors[colorIndex % streetColors.length]!;
    const w = kind === 'apartments' ? 4.58 : 3, d = kind === 'apartments' ? 3.70 : 3.15;
    const pattern = kind === 'crescent' || kind === 'terraces' ? 'gallery' : kind === 'apartments' ? 'pilasters' : 'shutters';
    add(g, part('foot/' + w, p => foundation(p, w, d)));
    if (rise) add(g, part('stair/' + rise, p => stair(p, rise)));
    for (let level = 0; level < floors; level++) {
      const ground = level === 0;
      const style = ground ? (pattern === 'shutters' ? 'sash' : 'fanlight') : upperWindows[kind][windowSeed % 2 === 0 ? 0 : 1];
      const phase = (windowSeed + level) % 3;
      const key = [pattern, w, color, ground, style, phase, ground && !!rise].join('/');
      const floor=part(key, p => storey(p, w, d, floorHeight, color, pattern, ground, style, phase, !rise));
      const room=level-(floors-additions)+1;
      if(room>0)floor.name='Room floor '+room;
      add(g, floor, 0, level * floorHeight);
    }
    const top = floors * floorHeight;
    if (kind === 'terraces')
      add(g, part('pergola', plantedTerrace), 0, top);
    else if (kind === 'apartments')
      add(g, part('mansard', p => { mansard(p, w + .18, d + .16); chimneypot(p, -1.30, .80, -.72); }), 0, top);
    else {
      const material = (colorIndex + windowSeed) % 3 === 0 ? 'slate' : 'clay';
      const gable = kind === 'houses' || kind === 'steps';
      const cap = part('roof/' + gable + '/' + material, p => {
        const roofW = (gable ? d : w) + .22, roofD = (gable ? w : d) + .24;
        roof(p, roofW, roofD, .04, gable ? .97 : .64, material, gable ? .96 : .61);
        tileCourses(p, roofW, roofD, .04, gable ? .97 : .64, gable ? .96 : .61, material === 'slate');
        chimneypot(p, roofW * .25, gable ? .59 : .43, -.35);
        if (gable) {
          for (const side of [1, 3]) p.face(side, () => {
            p.box('wood', 0, .36, -.025, .57, .49, .13);
            p.box('recess', 0, .36, .045, .43, .37, .025);
            for (let i = 0; i < 4; i++)
              p.box('sage', 0, .24 + i * .085, .064, .44, .036, .052);
            p.box('lintel', 0, .12, .045, .66, .065, .17);
            const pediment = new T.Shape();
            pediment.moveTo(-.40, .55);
            pediment.lineTo(0, .77);
            pediment.lineTo(.40, .55);
            pediment.closePath();
            p.relief('wood', pediment, .15, 0, 0, -.09);
            for (const sign of [-1, 1])
              p.rod('lintel', p.vec(sign * .40, .55, .065), p.vec(0, .77, .065), .045);
          }, roofW / 2 - .028);
        }
      });
      add(g, cap, 0, top, 0, gable ? Math.PI / 2 : 0);
    }
    return g;
  }
  function street(kind: Street, seed: number, width: number, additions:number,district?:RiverDistrict) {
    const g = new T.Group(), apartments = kind === 'apartments';
    const pitch = apartments ? 5.26 : kind === 'crescent' ? 3.86 : 3.48;
    const count = Math.max(1, Math.min(3, Math.round(width / pitch)));
    const span = count * pitch;
    g.scale.x = Math.min(1, 9.9 / span);
    for (let i = 0; i < count; i++) {
      const centered = i - (count - 1) / 2;
      const n = (seed >>> (i * 6)) % 43;
      const floors = apartments ? 4 + n % 2 : kind === 'steps' ? 2 + i : kind === 'crescent' ? 3 : 2 + n % 2;
      const rise = kind === 'steps' ? .4 + i * .25 : 0;
      const z = kind === 'crescent' ? centered * centered * .28 : (n % 3) * .12;
      const angle = kind === 'crescent' ? -centered * .15 : (n % 3 - 1) * .025;
      const tint=kind==='crescent'?seed:n,palette=district && districtColors[district];
      const color=palette?palette[tint%palette.length]!:tint%5;
      const home = dwelling(kind, floors+additions, color, (seed >>> (i*5+3)) % 6, additions, rise);
      add(g, home, centered * pitch, rise, z, angle);
    }
    return g;
  }
  function build(kind: Building, seed: number, width: number, additions=0,district?:RiverDistrict,elevation=seed%6) {
    if (isRiverVenue(kind)) return buildRiverVenue(kind,elevation,additions,part);
    const g = new T.Group();
    switch (kind) {
      case 'houses':
      case 'steps':
      case 'terraces':
      case 'crescent':
      case 'apartments':
        return street(kind, seed, width, additions,district);
      case 'market': {
        const bays = Math.max(3, Math.min(6, Math.round(width / 1.54)));
        const awning = (['ochre', 'sage', 'clay'] as const)[seed % 3]!;
        add(g, part('market/' + bays + '/' + awning, p => landmarks.market(p, bays, awning)));
        break;
      }
      case 'arches':
        add(g, part('public-loggia', p => {
          foundation(p,5.1,2.8);
          p.entrance(0,.16,1.4);
          for(const side of [-1,1])for(const x of [-2.25,-.75,.75,2.25]){
            p.box('stone',x,.98,side, .24,1.68,.29);
            if(x<2)arch(p,'lintel',x+.78,1.35,side,.77,.65,.12,.19);
          }
          roof(p,5.23,2.95,2.08,.67,'slate');
        }));
        break;
      case 'beacon':
        add(g, part('lighthouse', landmarks.lighthouse));
        add(g, dwelling('houses', 1, 1, seed), -3.91, 0, -.38);
        break;
      case 'belfry':
        add(g, dwelling('crescent', 2, 3, seed), 1.50, 0, -.26);
        add(g, part('belfry', landmarks.belfry), -1.89, 0, .48);
        break;
      case 'crane':
        add(g, part('warehouse', landmarks.warehouse), -2.13, 0, -.62);
        add(g, part('crane', landmarks.crane), 2.69, 0, .64, -.28);
        break;
      default:
        add(g, part(kind, landmarks[kind]));
    }
    return g;
  }
  function outbuilding(kind:'studio'|'pergola'|'shed'){
    if(kind==='pergola')return part('pergola',plantedTerrace);
    if(kind==='shed')return part('warehouse',landmarks.warehouse);
    return dwelling('houses',1,1,2);
  }
  function skyline(kind:RiverVenue,elevation:number,additions:number,windows?:T.Material){
    return buildVenueSkyline(kind,elevation,additions,part,windows);
  }
  return { build, skyline, outbuilding, dispose() { templates.clear(); workshop.dispose(); } };
}
