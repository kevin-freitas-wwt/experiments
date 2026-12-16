import * as THREE from "three";
import { scatter, buildRockfall } from "./rocks.js";
import { seeded } from "./noise.js";
import { survey } from "./materials.js";
import { glowSprite } from "./glow.js";

const down = new THREE.Vector3( 0, -1, 0 );
const ray = new THREE.Raycaster();
export function surface( cell, x, z, upward = false ) {
    const origin = cell.group.position.clone().add( new THREE.Vector3( x, 1.55, z ) );
    ray.set( origin, upward ? new THREE.Vector3( 0, 1, 0 ) : down );
    ray.far = 4.5;
    return ray.intersectObjects( cell.meshes, false )[ 0 ]?.point;
}

function decorate( built, level, rand ) {
    const drips = [], steam = [], embers = [];
    const wet = new THREE.MeshStandardMaterial( { color: 0x455c68, metalness: .36, roughness: .09, transparent: true, opacity: .78 } );
    const cable = new THREE.MeshStandardMaterial( { color: 0x352920 } );
    const puddle = new THREE.CircleGeometry( 1, 22 );
    const point = new THREE.Vector3();
    for ( const cell of built.cells.values() ) {
        const base = cell.group.position;
        if ( cell.liquid ) {
            const points = cell.liquidMesh.geometry.attributes.position;
            for ( let i = 0; i < 16; i++ ) {
                point.fromBufferAttribute( points, Math.floor( rand() * points.count ) );
                const p = cell.liquidMesh.localToWorld( point.clone() );
                if ( i % 4 === 0 ) {
                    const mist = glowSprite( cell.liquid, .7, .1 );
                    built.group.add( mist );
                    steam.push( { p, mist, phase: rand() } );
                }
                embers.push( { p, phase: rand() } );
            }
            continue;
        }
        scatter(cell);
        if ( cell.blocked ) buildRockfall(cell);
        if ( cell.lamp ) {
            // A short hanging power lead beside each fixture.
            const roof = surface( cell, 0, 0, true );
            if ( roof ) {
                const path = new THREE.CatmullRomCurve3( [ roof, roof.clone().add( new THREE.Vector3(.3,-.39,0) ),
                    roof.clone().add( new THREE.Vector3(.68,-.31,.1) ), roof.clone().add( new THREE.Vector3(1.32,.55,.1) ) ] );
                built.group.add( new THREE.Mesh( new THREE.TubeGeometry( path, 14, .023, 6, false ), cable ) );
            }
        }
        if ( cell.blocked || (level.name === "descent" && cell.y !== 2) || cell.faces.includes("down") ) continue;
        const p = surface( cell, .16, -.08 ), roof = surface( cell, .16, -.08, true );
        if ( !p || !roof || roof.y - p.y > 5 ) continue;
        const pool = new THREE.Mesh( puddle, wet );
        pool.rotation.x = -Math.PI/2;
        pool.scale.set( .28+rand()*.21, .19+rand()*.13, 1 );
        pool.position.copy( p ).y += .015;
        built.group.add( pool );
        drips.push( { p, roof, phase: rand(), last: 0 } );
    }
    return { drips, embers, steam };
}

function cloud( scene, count, color, size ) {
    const geo = new THREE.BufferGeometry();
    const vertices = new THREE.BufferAttribute( new Float32Array( count * 3 ), 3 );
    geo.setAttribute( "position", vertices );
    const points = new THREE.Points( geo, new THREE.PointsMaterial( {
        color, size, transparent: true, depthWrite: false, opacity: .68, blending: THREE.AdditiveBlending
    } ) );
    points.frustumCulled = false;
    scene.add( points );
    return vertices;
}

export function createEffects( built, scene, level, camera, sound ) {
    const rand = seeded( 1917 );
    const { drips, embers, steam } = decorate( built, level, rand );
    const drops = cloud( scene, drips.length, 0xbcd9ff, .024 );
    const sparks = cloud( scene, embers.length, 0xffad51, .03 );
    const dust = cloud( scene, 135, 0xfcd398, .009 );
    const grit = cloud( scene, 72, 0x927655, .024 );
    const rising = [];
    const motes = Array.from( { length: dust.count }, () => new THREE.Vector3( rand()*8, rand()*8, rand()*8 ) );
    const p = new THREE.Vector3(), aim = new THREE.Vector3();
    const lamp = new THREE.SpotLight( 0xffedce, 90, 38, .61, .82, 2 );
    const spill = new THREE.SpotLight( 0xffe5ba, 24, 12, 1.1, .92, 2 );
    scene.add( lamp, lamp.target, spill, spill.target );
    survey.uDescent.value = level.name === "descent" ? 1 : 0;

    function burst( point, strength ) {
        for ( let i = 0; i < 30*strength && rising.length < grit.count; i++ ) {
            const a = rand()*6.28;
            rising.push( { point: point.clone(), a, age: 0, force: 1+rand()*strength*3 } );
        }
    }

    function update( dt, t, player, beam, reduced ) {
        survey.uClock.value = t;
        survey.uHot.value = reduced ? 0 : Math.max( player.heat, player.danger * .8 );
        for ( const light of built.lamps ) light.update( t, reduced );
        for ( const flare of built.flares ) flare.update( dt, t );
        for ( const lava of built.liquids ) lava.update( t );
        camera.getWorldDirection( p );
        aim.lerp( p, reduced || !aim.lengthSq() ? 1 : 1 - Math.exp( -23*dt ) ).normalize();
        lamp.position.copy( camera.position ).y -= .08;
        spill.position.copy( lamp.position );
        lamp.target.position.copy( lamp.position ).add( aim );
        spill.target.position.copy( lamp.target.position );
        lamp.angle = beam === "focus" ? .34 : .73;
        lamp.intensity = beam === "off" ? 0 : beam === "focus" ? 290 : 115;
        spill.intensity = beam === "off" ? 0 : beam === "focus" ? 10 : 29;
        for ( let i = 0; i < motes.length; i++ ) {
            const m = motes[i];
            p.set( m.x+Math.sin(t*.41+i)*.21, m.y-t*.084, m.z ).sub( camera.position );
            for ( const axis of ["x","y","z"] ) p[axis] -= 8*Math.round( p[axis]/8 );
            const d = p.length();
            if ( beam !== "off" && d > .8 && p.dot( aim ) > d * Math.cos(lamp.angle) ) {
                p.add( camera.position );
                dust.setXYZ( i, p.x,p.y,p.z );
            } else dust.setXYZ( i, 0,-500,0 );
        }
        drips.forEach( ( d,i ) => {
            const f = ( t / 4.7 + d.phase ) % 1;
            const y = d.roof.y - (d.roof.y-d.p.y)*(f*6)**2;
            drops.setXYZ( i,d.p.x,f < 1/6 ? y : -500,d.p.z );
            if ( f >= 1/6 && d.last < 1/6 && d.p.distanceTo( camera.position ) < 12 ) sound.drip( d.p );
            d.last = f;
        } );
        embers.forEach( ( e,i ) => {
            const f = ( t*.7 + e.phase ) % 1;
            sparks.setXYZ( i,e.p.x+f*.1,f<.62 ? e.p.y+f*1.5 : -500,e.p.z+Math.sin(t+i)*.11 );
        } );
        for ( const s of steam ) {
            const f = ( t*.32 + s.phase ) % 1;
            s.mist.position.copy( s.p ).y += .14 + f*1.45;
            s.mist.scale.setScalar( .35 + f*1.3 );
            s.mist.material.opacity = Math.sin(f*Math.PI)*.16;
        }
        for ( let i = grit.count-1; i >= 0; i-- ) {
            const g = rising[i];
            if ( !g || (g.age += dt) > .52 ) {
                if ( g ) rising.splice(i,1);
                grit.setXYZ( i,0,-500,0 );
                continue;
            }
            const r = (.18+g.age)*g.force;
            grit.setXYZ( i,g.point.x+Math.cos(g.a)*r,g.point.y+.06+g.age*(2.2-4*g.age),g.point.z+Math.sin(g.a)*r );
        }
        for ( const attr of [ grit, sparks, drops, dust ] ) attr.needsUpdate = true;
    }
    return { burst, update };
}
