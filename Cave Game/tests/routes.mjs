// Run with Node and three@0.186.1 available. Only textures and sound are stubbed.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as THREE from "three";

const noop = () => {};
const ctx = new Proxy({
    createRadialGradient: () => ({addColorStop:noop}),
    getImageData: (x,y,w,h) => ({data:new Uint8ClampedArray(w*h*4)})
}, {get:(o,k)=>o[k]??noop});
globalThis.document = {createElement:()=>({getContext:()=>ctx})};
const {buildLevel} = await import("../src/level.js");
const {createPlayer} = await import("../src/player.js");
const {createGear} = await import("../src/gear.js");
const {createEffects} = await import("../src/effects.js");
const {createClearing} = await import("../src/clearing.js");
const sound = new Proxy({}, {get:()=>noop});
const fps = Number(process.argv[2] || 60);
assert.ok(fps >= 17 && fps <= 240);
const dt = 1/fps;

for ( const name of ["descent","sample","gallery"] ) {
    const level = JSON.parse(readFileSync(new URL("../levels/"+name+".json",import.meta.url)));
    const world = buildLevel(level);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera();
    scene.add(world.group,camera);
    scene.updateMatrixWorld(true);
    const fx = createEffects(world,scene,level,camera,sound);
    const p = createPlayer(world,level.spawn,camera,sound,fx);
    let won = false, time = 0;
    const gear = createGear(world,level,p,camera,sound,noop,()=>won=true);
    const tools = createClearing(world,camera,sound,noop);
    const tick = (...keys) => {
        time += dt;
        p.update(dt,new Set(keys),time,false);
    };
    tick();
    fx.update(dt,time,p,"wide",false);
    gear.throwFlare();
    for ( let i=0; i<3*fps; i++ ) gear.update(dt,time+i*dt);
    assert.equal(gear.activeTips().length,1);
    assert.equal(gear.thrown.some(f=>f.resting),true);
    gear.mark();
    assert.equal(gear.markers.length,1);
    gear.ping(time);
    if ( name==="gallery" ) {
        console.log(name,"loaded at",fps,"fps");
        continue;
    }
    const pos = () => p.feet.toArray().map(n=>n.toFixed(2)).join(",");
    function walk(x,z) {
        const dx = () => x*6-p.feet.x, dz = () => z*6-p.feet.z;
        const gap = () => Math.hypot(dx(),dz());
        for ( let i=0; i<8*fps && gap()>.29; i++ ) {
            camera.rotation.y = Math.atan2(-dx(),-dz());
            tick("forward");
        }
        assert.ok(gap()<.36,"Blocked walking to "+[x,z]+" at "+pos());
        for ( let i=0; i<.58*fps; i++ ) tick();
        assert.ok(p.heat<1,"Overheating at "+pos());
    }
    function rise(y) {
        for ( let i=0; i<4*fps && p.feet.y<y*6+.36; i++ ) tick("lift");
        assert.ok(p.feet.y>=y*6+.36,"Blocked ascending at "+pos());
        p.hover=true;
        for ( let i=0; i<.25*fps; i++ ) tick();
    }
    function land() {
        for ( let i=0; i<4*fps && !p.grounded; i++ ) tick("down");
        assert.ok(p.grounded,"Failed to land at "+pos());
    }
    function use() {
        const station = gear.stations.find(s=>s.cell===p.cell);
        assert.ok(station,"Station missing at "+pos());
        camera.lookAt(station.target);
        assert.ok(gear.prompt().startsWith("R"),"Cannot interact at "+pos());
        gear.use();
        camera.rotation.x=0;
    }
    function clearPassage(x,y,z,blast) {
        const cell = world.cells.get([x,y,z].join(","));
        assert.ok(cell.blocked,"Expected a cave-in");
        const target = cell.group.position.clone();
        target.y += 1.6;
        camera.lookAt(target);
        tools.update(dt,false,false);
        assert.ok(tools.active,"Cannot see cave-in from "+pos());
        if ( blast ) {
            tools.toss();
            for ( let i=0; i<3.1*fps; i++ ) tools.update(dt,false,false);
        } else {
            for ( let i=0; i<fps; i++ ) tools.update(dt,true,false);
            assert.ok(tools.progress>.45 && tools.progress<.6);
            const progress = tools.progress;
            tools.update(dt,false,false);
            assert.equal(tools.progress,progress);
            for ( let i=0; i<fps; i++ ) tools.update(dt,true,true);
        }
        assert.equal(cell.blocked,false,"Failed to clear "+[x,y,z]);
        assert.equal(cell.rockfall.visible,false);
        camera.rotation.x=0;
    }
    if ( name==="descent" ) {
        walk(0,2);
        camera.rotation.y = -Math.PI/2;
        for ( let i=0; i<2*fps; i++ ) tick("forward","run");
        assert.ok(p.feet.x>3 && p.feet.x<6,"Cave-in must stop running");
        for ( let i=0; i<fps; i++ ) tick("forward","lift");
        assert.ok(p.feet.x<6,"Cave-in must stop flight");
        land();
        clearPassage(1,3,2,true);
        walk(2,2); walk(2,3); land(); walk(2,4); use();
        p.reset(); tick(); assert.equal(p.cell.station,"Strange air");
        walk(2,2); clearPassage(3,2,2,false); walk(5,2); land();
        walk(5,3); use(); assert.equal(gear.count,5);
        walk(5,1); clearPassage(4,1,1,true); walk(3,1); walk(3,0); use();
        walk(3,1); walk(2,1); land(); walk(2,0); use();
        walk(2,2);
        for ( let i=0; i<2.5*fps; i++ ) tick();
        assert.equal(p.heat,1,"Lava did not overheat suit");
        p.reset(); tick(); assert.equal(p.cell.station,"checkpoint");
        assert.equal(p.heat,0);
        walk(2,1); rise(0); walk(2,5); walk(5,5); land(); use();
        rise(0); walk(2,5); walk(2,1); rise(1); walk(5,1); walk(5,2);
        rise(2); walk(4,2); rise(3); walk(0,2); walk(0,0); land(); use();
    } else {
        // A throw at ordinary rock must leave the pile intact.
        camera.rotation.y = Math.PI/2;
        tools.toss();
        for ( let i=0; i<3.1*fps; i++ ) tools.update(dt,true,false);
        assert.ok(world.cells.get("0,0,1").blocked);
        clearPassage(0,0,1,false); walk(0,2); walk(1,2); use(); walk(2,2); rise(1); walk(0,2); land(); use();
        rise(1); walk(2,2); land(); walk(0,2); walk(0,0); use();
    }
    assert.ok(won);
    console.log(name,"complete at",fps,"fps");
}
