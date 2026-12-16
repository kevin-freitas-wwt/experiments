import * as THREE from "three";
import { buildFlare } from "./flare.js";
import { glowSprite } from "./glow.js";
import { surface } from "./effects.js";
import { survey } from "./materials.js";
import { CELL } from "./sections.js";

const ray = new THREE.Raycaster();
const direction = new THREE.Vector3();
const entries = {
    "Strange air": "The fans stopped. We followed the draft east to the next drop.",
    "Fault line": "Go west from the fork. We left a relay below, before the lava.",
    "Last crossing": "All crew evacuated via the vent. Take our readings back up.",
    "Flight test": "Flight test passed. Return through the chimney or take the loop."
};

function badge( text, color ) {
    const canvas = document.createElement("canvas");
    canvas.width = 256;
    canvas.height = 128;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#0a1820";
    ctx.fillRect(0,0,256,128);
    ctx.lineWidth = 10;
    ctx.strokeStyle = ctx.fillStyle = color;
    ctx.strokeRect(4,4,248,120);
    ctx.textAlign = "center";
    ctx.font = "bold 78px monospace";
    ctx.fillText( text,128,91 );
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    const tag = new THREE.Sprite( new THREE.SpriteMaterial({map,toneMapped:false}) );
    tag.scale.set(.42,.21,1);
    return tag;
}

function station( cell, type, index ) {
    const group = new THREE.Group();
    const supply = type === "supply", exit = type === "exit";
    const spot = surface( cell, .54, exit ? -.86 : -.17 ) || surface( cell, 0, 0 );
    group.position.copy( spot ).sub( cell.group.position );
    cell.group.add( group );
    const color = supply ? "#a8deff" : exit ? "#6bf4df" : "#ffb345";
    const box = new THREE.BoxGeometry();
    const metal = new THREE.MeshStandardMaterial({ color:0x566374, roughness:.52, metalness:.23 });
    const casing = new THREE.MeshStandardMaterial({ color: supply ? 0x5b91b5 : 0xe57919 });
    const led = new THREE.MeshBasicMaterial({color,toneMapped:false});
    function part( mat,x,y,z,w,h,d ) {
        const o = new THREE.Mesh(box,mat);
        o.scale.set(w,h,d);
        o.position.set(x,y,z);
        group.add(o);
    }
    part(metal,0,.12,0,.64,.33,.45);
    part(casing,0,.28,0,.66,.12,.46);
    for ( const x of [-.22,.22] ) part(metal,x,.2,0,.06,.35,.48);
    if ( !supply ) {
        part(metal,0,.8,0,.09,1,.09);
        part(casing,0,.73,0,.16,.52,.16);
        part(led,0,1.26,0,.14,.17,.14);
        part(metal,0,1.36,0,.17,.04,.17);
    }
    const label = badge( supply ? "+" : exit ? "OUT" : type === "checkpoint" ? "CP" : "0"+index,color );
    label.position.y = supply ? .49 : 1.01;
    group.add(label);
    const glow = glowSprite(color,1.45,.85);
    glow.position.y = supply ? .52 : 1.29;
    group.add(glow);
    return { type, cell, group, label, glow, led, spot, used:false,
        target: spot.clone().add( new THREE.Vector3(0,supply ? .41 : 1.1,0) ) };
}

export function createGear( built, level, player, camera, sound, notify, finish ) {
    const stations = [], markers = [], thrown = [];
    const colliders = built.ground ? [ built.ground ] : [];
    let total = 0, found = 0, ammo = 5, serial = 0, pingAt = -10, target;
    const gallery = level.name === "gallery";
    for ( const c of built.cells.values() ) {
        colliders.push(...c.meshes);
        const type = c.station || ( !gallery && c.x === level.spawn.x && c.y === level.spawn.y && c.z === level.spawn.z ? "exit" : "" );
        if ( !type ) continue;
        if ( entries[type] ) total++;
        stations.push( station(c,type,total) );
    }
    // Recycle a fixed set of lights to avoid a shader rebuild on each throw.
    for ( let i=0; i<5; i++ ) {
        const f = buildFlare( {x:i,y:0,z:0}, built.group,true );
        f.group.visible = false;
        f.light.intensity = 0;
        thrown.push( { ...f, age:Infinity, velocity:new THREE.Vector3() } );
    }

    function throwFlare() {
        if ( !ammo && !gallery ) return notify("No flares left. Look for a blue supply case.");
        if ( !gallery ) ammo--;
        const f = thrown.reduce( (a,b) => a.age>b.age ? a : b );
        f.age = 0;
        f.resting = false;
        f.group.visible = true;
        f.group.position.copy(camera.position);
        f.group.rotation.z = 0;
        camera.getWorldDirection(f.velocity).multiplyScalar(8.3);
        f.velocity.y += 1.35;
        sound.beep(290);
    }

    function moveFlare( f,dt,t ) {
        f.age += dt;
        if ( f.age >= 75 ) {
            f.group.visible = false;
            f.light.intensity = 0;
            return;
        }
        const pos = f.group.position;
        if ( !f.resting ) {
            f.velocity.y -= dt*16;
            f.group.rotation.z += dt*8;
            const distance = f.velocity.length()*dt;
            ray.set(pos,direction.copy(f.velocity).normalize());
            ray.far = distance+.045;
            const hit = ray.intersectObjects(colliders,false)[0];
            if ( hit ) {
                const normal = hit.face.normal.clone().transformDirection(hit.object.matrixWorld);
                pos.copy(hit.point).addScaledVector(normal,.05);
                f.velocity.reflect(normal).multiplyScalar(.29);
                if ( f.velocity.length() > .8 ) sound.impact(pos);
                if ( normal.y > .42 && f.velocity.length() < 1.85 ) {
                    f.resting = true;
                    f.group.rotation.z = 0;
                }
            } else pos.addScaledVector(f.velocity,dt);
            if ( pos.y < -40 ) f.age = 75;
        }
        f.smoke.visible = f.resting;
        f.light.position.copy(pos).y += .2;
        f.update(dt,t);
        f.light.intensity *= THREE.MathUtils.clamp((75-f.age)/4,0,1);
    }

    function mark() {
        if ( !player.grounded || player.danger > 0 ) return notify("Land on dry ground to place a marker.");
        const marker = new THREE.Group();
        marker.position.copy(player.feet);
        marker.add(new THREE.Mesh(new THREE.CylinderGeometry(.027,.067,.76,6),
            new THREE.MeshBasicMaterial({color:0x71dcca})));
        marker.children[0].position.y = .37;
        const number = String(++serial).padStart(2,"0");
        const tag = badge(number,"#79ebda");
        tag.position.y = .79;
        marker.add(tag);
        const glow = glowSprite(0x70ffcd,.95,.65);
        glow.position.y = .68;
        marker.add(glow);
        built.group.add(marker);
        markers.push({number,position:marker.position,marker});
        if ( markers.length > 24 ) {
            const old = markers.shift().marker;
            built.group.remove(old);
            old.children[0].geometry.dispose();
            old.children[1].material.map.dispose();
            old.children.forEach( c => c.material.dispose() );
        }
        sound.beep();
        notify("Marker "+number+" placed");
    }

    function ping( t ) {
        if ( t-pingAt < 2.4 ) return;
        pingAt = t;
        survey.uOrigin.value.copy(camera.position);
        sound.ping();
        const nearest = stations.filter(s=>found===total ? s.type==="exit" : entries[s.type] && !s.used)
            .sort((a,b)=>a.target.distanceTo(player.feet)-b.target.distanceTo(player.feet))[0];
        if ( nearest ) {
            const v = nearest.target.clone().sub(camera.position);
            const angle = Math.round((Math.atan2(v.x,-v.z)*180/Math.PI+360)%360);
            notify( (found===total ? "Exit" : "Log signal")+" · "+Math.round(v.length())+" m · "+angle+"° · "+
                (Math.abs(v.y)<3 ? "same level" : v.y>0 ? "above" : "below") );
        } else notify("Survey pulse sent");
    }

    function prompt() {
        target = null;
        const view = camera.getWorldDirection(new THREE.Vector3());
        let best = .79;
        for ( const s of stations ) {
            if ( !s.group.visible ) continue;
            direction.copy(s.target).sub(camera.position);
            const d = direction.length();
            if ( d > 3.15 ) continue;
            const dot = direction.normalize().dot(view);
            if ( dot < best && !(d < 1.85 && dot > .28 && !target) ) continue;
            ray.set(camera.position,direction);
            ray.far = d-.12;
            if ( ray.intersectObjects(player.colliders,false).length ) continue;
            target = s;
            best = dot;
        }
        if ( !target ) return "";
        const { type, used } = target;
        if ( type === "exit" ) return found===total ? "R · Extract" : "Entrance · "+(total-found)+(total-found===1?" log remaining":" logs remaining");
        if ( type === "supply" ) return "R · Refill flares";
        if ( used ) return "R · Set checkpoint";
        return type==="checkpoint" ? "R · Activate relay" : "R · Recover log + set checkpoint";
    }

    function use() {
        prompt();
        if ( !target ) return notify("Face a nearby beacon or supply case.");
        const s = target;
        if ( s.type === "exit" ) {
            if ( found===total ) finish();
            else notify("Recover the remaining logs first. Press G for a bearing.");
            return;
        }
        if ( s.type === "supply" ) {
            if ( ammo===5 ) return notify("Flares full");
            ammo = 5;
            s.group.visible = false;
            sound.beep();
            return notify("Five flares ready");
        }
        // All stations are placed on dry, non-shaft cells.
        player.checkpoint.position.copy(s.cell.group.position);
        player.checkpoint.yaw = camera.rotation.y;
        if ( !s.used && entries[s.type] ) {
            found++;
            notify(s.type+" — "+entries[s.type],6);
        } else notify("Checkpoint saved");
        sound.beep(1040);
        s.led.color.setHex(0x6fffd1);
        s.glow.material.color.setHex(0x6fffd1);
        s.used = true;
    }

    function update( dt,t ) {
        survey.uRadius.value = t-pingAt < 2.4 ? (t-pingAt)*9 : -5;
        for ( const f of thrown ) if ( f.group.visible ) moveFlare(f,dt,t);
        for ( const s of stations ) s.glow.material.opacity = s.used ? .24 : .62+.27*Math.sin(t*3);
    }

    return { stations, markers, thrown, throwFlare, mark, ping, prompt, use, update,
        activeTips: () => thrown.filter(f=>f.group.visible).map(f=>f.light.position),
        get logs() {
            return stations.filter(s=>s.used && entries[s.type]).map(s=>s.type+" — "+entries[s.type]);
        },
        get count() { return gallery ? "∞" : ammo; },
        get objective() { return gallery ? "" : found===total ? "Return to entrance" : "Field logs   "+found+" / "+total; }
    };
}
