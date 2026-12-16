import { CELL } from "./sections.js";
import { key } from "./level.js";

const offsets = { n:[0,-1], s:[0,1], e:[1,0], w:[-1,0] };
const gold = "#ffc16b", mint = "#79ebda", white = "#faf4e6";
const scale = 64;
const xy = p => [p.x*scale/CELL,p.z*scale/CELL];
const text = (x,y,value,color=white) =>
    `<text x="${x}" y="${y+5}" text-anchor="middle" fill="${color}" font-size="14" font-weight="bold">${value}</text>`;

export function createMap( built, player, gear, level ) {
    const visited = new Set();
    const panel = document.getElementById("map");
    const plan = document.getElementById("plan");
    const cells = [...built.cells.values()];
    const top = Math.max(...cells.map(c=>c.y));
    const bottom = Math.min(...cells.map(c=>c.y));
    const left = Math.min(...cells.map(c=>c.x))-1;
    const north = Math.min(...cells.map(c=>c.z))-1;
    const width = Math.max(...cells.map(c=>c.x))-left+1;
    const height = Math.max(level.spawn.z,...cells.map(c=>c.z))-north+1;
    plan.setAttribute("viewBox",[left,north,width,height].map(n=>n*scale).join(" "));
    const floorOf = p => level.ground && Math.abs(p.y)<.05 ? 0 : Math.floor(p.y/CELL);
    let layer = top;
    function draw() {
        document.getElementById("layer").textContent = "N ↑   /   Level "+(top-layer+1)+" of "+(top-bottom+1);
        let lines = "", icons = "";
        for ( const c of cells ) {
            if ( c.y!==layer || !visited.has(c) && level.name!=="gallery" ) continue;
            const x=c.x*scale, y=c.z*scale;
            for ( const f of c.faces ) {
                if ( offsets[f] ) {
                    const [dx,dz] = offsets[f];
                    const other = built.cells.get(key(c.x+dx,c.y,c.z+dz));
                    const length = visited.has(other) ? 33 : 24;
                    lines += `<path d="M${x} ${y}l${dx*length} ${dz*length}" stroke="${c.liquid ? "#b74c28" : "#355565"}" stroke-width="23" stroke-linecap="round"/>`;
                } else icons += text(x+(f==="up"?-14:14),y,f==="up"?"↑":"↓",gold);
            }
            if ( c.blocked ) icons += text(x,y,"×",gold);
            if ( c.flare ) icons += text(x-12,y-13,"•","#ff7657");
            const s = gear.stations.find(s=>s.cell===c);
            if ( s?.group.visible ) icons += text(x,y,s.type==="exit"?"◎":s.type==="supply"?"+":s.used?"◆":"◇",s.used?mint:gold);
        }
        for ( const m of gear.markers ) if ( floorOf(m.position)===layer ) {
            const [x,y]=xy(m.position);
            icons += text(x,y+16,m.number,mint);
        }
        for ( const p of gear.activeTips() ) if ( Math.floor(p.y/CELL)===layer ) icons += text(...xy(p),"•","#ff7657");
        if ( layer===floorOf(player.feet) ) {
            const [x,y]=xy(player.feet);
            icons += `<path d="M0 -12L8 9 0 5 -8 9Z" transform="translate(${x} ${y}) rotate(${player.heading})" fill="${mint}" stroke="#09232b" stroke-width="2"/>`;
        }
        plan.innerHTML = lines+icons;
    }
    return {
        visit() {
            const c = player.cell;
            if ( !c || visited.has(c) ) return false;
            visited.add(c);
            return true;
        },
        get count() { return visited.size; },
        get open() { return !panel.hidden; },
        toggle() {
            panel.hidden = !panel.hidden;
            layer = clampLayer(floorOf(player.feet));
            if ( !panel.hidden ) draw();
        },
        change( by ) { layer = clampLayer(layer+by); draw(); }
    };
    function clampLayer( n ) { return Math.max(bottom,Math.min(top,n)); }
}
