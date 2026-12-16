import * as THREE from "three";
import { glowSprite } from "./glow.js";

const vector = () => new THREE.Vector3();
const up = new THREE.Vector3(0,1,0);

function makeStick() {
    const group = new THREE.Group();
    const canvas = document.createElement("canvas");
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#db3120";
    ctx.fillRect(0,0,256,256);
    ctx.fillStyle = "#ffe4a1";
    ctx.fillRect(0,18,256,14);
    ctx.fillRect(0,224,256,14);
    ctx.font = "900 46px monospace";
    for ( const x of [70,198] ) {
        ctx.save();
        ctx.translate(x,170);
        ctx.rotate(-Math.PI/2);
        ctx.fillText("TNT",0,0);
        ctx.restore();
    }
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    group.add(new THREE.Mesh(new THREE.CylinderGeometry(.068,.068,.45,16),
        new THREE.MeshBasicMaterial({map,toneMapped:false})));
    const spark = glowSprite(0xff9b30,.55,1);
    spark.position.y = .24;
    group.add(spark);
    group.visible = false;
    return group;
}

function makeBeam() {
    const beam = new THREE.Group();
    for ( const [radius,color,opacity] of [[.006,0xe5ffff,1],[.024,0x23eeff,.29],[.058,0x00ccff,.075]] ) {
        const mat = new THREE.MeshBasicMaterial({
            color, opacity, blending:THREE.AdditiveBlending, transparent:true, depthWrite:false, toneMapped:false
        });
        beam.add(new THREE.Mesh(new THREE.CylinderGeometry(radius,radius,1,8),mat));
    }
    beam.visible = false;
    return beam;
}

// Reuse one pool for glowing chips, angular fragments and dust.
function makeBurst(root) {
    const debris = new THREE.InstancedMesh(
        new THREE.DodecahedronGeometry(1),
        new THREE.MeshStandardMaterial({color:0x594839,flatShading:true}),42
    );
    debris.frustumCulled = false;
    debris.count = 0;
    root.add(debris);
    const temp = new THREE.Object3D();
    const chips = Array.from({length:debris.instanceMatrix.count},(_,i)=>{
        const mist = i%4===0 ? glowSprite(0xb99f88,1,.3) : null;
        if ( mist ) { mist.visible=false; root.add(mist); }
        return {p:vector(),v:vector(),mist,life:0};
    });
    function burst(point, size, reduced) {
        for ( const chip of chips ) {
            const r = Math.random;
            chip.p.copy(point).addScaledVector(chip.v.randomDirection(),size*r()*.66);
            chip.v.randomDirection().multiplyScalar((reduced ? .46 : 1)*size*(r()*3.8+1));
            chip.v.y += size*1.6;
            chip.life = chip.duration = .42+r()*.64;
            chip.size = size*(.041+r()*.136);
        }
    }
    function update(dt) {
        debris.count = 0;
        for ( const c of chips ) {
            if ( c.life<=0 ) continue;
            c.life = Math.max(0,c.life-dt);
            const f = c.life/c.duration;
            c.v.y -= 10*dt;
            c.p.addScaledVector(c.v,dt);
            temp.position.copy(c.p);
            temp.rotation.set(c.life*8,c.p.x+c.life*6,c.p.z);
            temp.scale.set(1,.57,.8).multiplyScalar(c.size*Math.min(f*3,1));
            temp.updateMatrix();
            debris.setMatrixAt(debris.count++,temp.matrix);
            if ( c.mist ) {
                c.mist.visible = f>0;
                c.mist.position.copy(c.p);
                c.mist.position.y += (1-f)**2*c.duration**2*5;
                c.mist.scale.setScalar(1+2*(1-f));
                c.mist.material.opacity = .32*f;
            }
        }
        debris.instanceMatrix.needsUpdate = true;
    }
    return {burst,update};
}

export function createClearing(built,camera,sound,notify) {
    const root = built.group;
    const stick = makeStick(), beam = makeBeam(), particles = makeBurst(root);
    const flare = glowSprite(0xff952f,1,1), tip = glowSprite(0x50ffff,.54,.94);
    const light = new THREE.PointLight(0x36f5ff,0,5,2);
    const flash = new THREE.PointLight(0xff8d35,0,8,2);
    flare.visible = tip.visible = false;
    root.add(stick,beam,tip,light,flare,flash);

    const cells = [...built.cells.values()];
    const surfaces = cells.flatMap(c=>c.meshes);
    if ( built.ground ) surfaces.push(built.ground);
    const ray = new THREE.Raycaster();
    const dir = vector(), origin = vector(), end = vector(), delta = vector();
    const velocity = vector();
    let cooldown=0, age=0, contact=null, countdown=0, pulse=0, cutting=false, focused=null;
    function firstHit(p,d,range) {
        ray.set(p,d);
        ray.far = range;
        return ray.intersectObjects(surfaces,false)[0];
    }

    function clear(mesh) {
        const cell = mesh.userData.rockfall;
        if ( !cell?.blocked ) return;
        cell.blocked = false;
        // Both the movement and flare raycasters cache mesh references.
        mesh.layers.disableAll();
        mesh.visible = false;
        focused = null;
        notify("Passage clear",1.7);
    }

    function toss() {
        if ( cooldown>0 ) return;
        cooldown = 3;
        age = 0;
        contact = null;
        stick.visible = true;
        stick.children[1].scale.setScalar(.55);
        stick.position.copy(camera.position);
        stick.rotation.set(0,0,.8);
        camera.getWorldDirection(velocity).multiplyScalar(12);
        velocity.y += 1.4;
        sound.beep(320);
    }

    function explode(reduced) {
        stick.visible = false;
        const p = stick.position;
        if ( contact?.object.userData.rockfall ) clear(contact.object);
        else {
            // A stick at the foot of a pile can clear it too. Solid cave walls
            // occlude nearby piles, so a miss around a corner stays a miss.
            for ( const c of cells ) {
                if ( !c.blocked || c.group.position.distanceTo(p)>4 ) continue;
                dir.copy(c.group.position).y += 1.6;
                dir.sub(p).normalize();
                if ( firstHit(p,dir,2.3)?.object === c.rockfall ) clear(c.rockfall);
            }
        }
        flash.position.copy(p);
        flare.position.copy(p);
        pulse = .38;
        particles.burst(p,1,reduced);
        sound.collapse(true);
    }

    function advanceStick(dt,reduced) {
        age += dt;
        if ( !contact ) {
            velocity.y -= dt*8;
            contact = firstHit(stick.position,dir.copy(velocity).normalize(),velocity.length()*dt+.1);
            if ( contact ) {
                stick.position.copy(contact.point).addScaledVector(dir,-.105);
                countdown = .76;
                sound.impact(stick.position);
            } else {
                stick.position.addScaledVector(velocity,dt);
                stick.rotation.x += dt*9;
            }
        } else {
            countdown -= dt;
            stick.children[1].scale.setScalar(.5+.24*Math.sin(age*25));
        }
        if ( contact ? countdown<=0 : age>=2.35 ) explode(reduced);
    }

    function update(dt,laser,reduced) {
        cooldown = Math.max(0,cooldown-dt);
        if ( stick.visible ) advanceStick(dt,reduced);
        const hit = firstHit(camera.position,camera.getWorldDirection(dir),9);
        focused = hit?.object.userData.rockfall ? hit.object : null;
        cutting = !!(laser && focused);
        beam.visible = laser;
        tip.visible = !!(laser && hit);
        light.intensity = tip.visible ? (cutting ? 3.8 : 1.1) : 0;
        if ( laser ) {
            // Emit just above the player's right temple, converge at the reticle.
            origin.set(.16,.135,-.31).applyQuaternion(camera.quaternion).add(camera.position);
            if ( hit ) end.copy(hit.point);
            else end.copy(camera.position).addScaledVector(dir,9);
            beam.position.lerpVectors(origin,end,.5);
            delta.subVectors(end,origin);
            beam.scale.y = delta.length();
            beam.quaternion.setFromUnitVectors(up,delta.normalize());
            light.position.copy(end).addScaledVector(dir,-.17);
            tip.position.copy(end).addScaledVector(dir,-.026);
            if ( focused ) {
                const fracture = focused.material.userData.fracture;
                const previous = fracture.value;
                fracture.value = Math.min(1,previous+dt/1.85);
                if ( fracture.value>=1 ) {
                    clear(focused);
                    particles.burst(end,.8,reduced);
                    sound.collapse(false);
                } else if ( Math.floor(previous*7)!==Math.floor(fracture.value*7) ) {
                    particles.burst(end,.18,reduced);
                    sound.impact(end);
                }
            }
        }
        sound.laser(laser,cutting);
        pulse = Math.max(0,pulse-dt);
        flare.visible = pulse>0;
        flare.scale.setScalar(reduced ? 1 : 1.4+(.38-pulse)*10);
        flare.material.opacity = pulse*(reduced ? .5 : 2);
        flash.intensity = (reduced ? 8 : 134)*(pulse/.38)**2;
        particles.update(dt);
    }

    return {update,toss,
        get active() { return !!focused; },
        get progress() { return focused?.material.userData.fracture.value ?? 0; },
        get status() {
            if ( stick.visible ) return contact ? "TNT · "+Math.max(0,countdown).toFixed(1)+" s" : "TNT airborne";
            return cooldown>0 ? "TNT · "+cooldown.toFixed(1)+" s" : "T · TNT ready";
        },
        get prompt() {
            if ( !focused ) return "";
            if ( cutting ) return "Cutting · "+Math.floor(this.progress*100)+"%";
            return "Cave-in · Hold click for laser"+(cooldown>0 ? "" : " · T to toss TNT");
        }
    };
}
