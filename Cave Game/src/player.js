import * as THREE from "three";
import { CELL } from "./sections.js";
import { cellAt, key } from "./level.js";
import { LIQUID_Y } from "./caves.js";

const EYE = 1.65;
const UP = new THREE.Vector3( 0, 1, 0 );
const DOWN = UP.clone().negate();
const approach = THREE.MathUtils.damp;
const ray = new THREE.Raycaster();
const origin = new THREE.Vector3();
const dir = new THREE.Vector3();

export function createPlayer( built, spawn, camera, sound, effects ) {
    const feet = new THREE.Vector3();
    const velocity = new THREE.Vector3();
    const state = {
        feet, grounded: false, flight: false, hover: false, vy: 0, heat: 0, danger: 0,
        colliders: [], spool: 0, heading: 0, speed: 0
    };
    let step = 0, compression = 0, sprint = 0, recovery = 0, lastKey;
    const checkpoint = { position: new THREE.Vector3( spawn.x, spawn.y, spawn.z ).multiplyScalar( CELL ), yaw: spawn.yaw || 0 };

    function locate() {
        const c = cellAt( feet );
        const k = key( c.x, c.y, c.z );
        if ( lastKey === k ) return;
        lastKey = k;
        state.grid = c;
        state.cell = built.cells.get( k );
        state.colliders = built.ground ? [ built.ground ] : [];
        for ( const cell of built.cells.values() ) {
            const distance = Math.max( Math.abs( cell.x - c.x ), Math.abs( cell.y - c.y ), Math.abs( cell.z - c.z ) );
            cell.group.visible = distance <= built.view;
            if ( distance <= 1 ) state.colliders.push( ...cell.meshes );
        }
    }

    function cast( height, direction, range, meshes = state.colliders ) {
        origin.copy( feet ).y += height;
        ray.set( origin, direction );
        ray.far = range;
        return ray.intersectObjects( meshes, false )[ 0 ];
    }

    function reset() {
        feet.copy( checkpoint.position );
        velocity.setScalar( 0 );
        Object.assign( state, { vy: 0, grounded: false, flight: false, hover: false, heat: 0, danger: 0, spool: 0, speed: 0 } );
        recovery = compression = sprint = step = 0;
        locate();
        const floor = cast( 1, DOWN, 3 );
        if ( floor ) feet.y = floor.point.y;
        camera.rotation.set( 0, checkpoint.yaw, 0, "YXZ" );
        camera.position.copy( feet ).y += EYE;
        locate();
    }

    function slide( axis, distance ) {
        if ( !distance ) return;
        dir.setScalar( 0 )[ axis ] = Math.sign( distance );
        const length = Math.abs( distance ) + 0.34;
        if ( cast( 0.81, dir, length ) || cast( 1.31, dir, length ) || cast( EYE, dir, length ) ) {
            velocity[ axis ] = 0;
        } else {
            feet[ axis ] += distance;
        }
    }

    function vertical( dt, keys, time ) {
        const up = keys.has( "lift" ), down = keys.has( "down" );
        if ( up || down ) state.hover = false;
        if ( up || state.hover || ( down && !state.grounded ) ) state.flight = true;
        const power = up ? 1 : state.hover ? 0.62 : state.flight ? 0.25 : 0;
        state.spool = approach( state.spool, power, 5, dt );
        if ( state.flight ) {
            const target = up ? 3.4 : down ? -4.3 : state.hover ? 0 : -1.8;
            const accel = up && state.vy >= 0 ? 5 : 23;
            state.vy += THREE.MathUtils.clamp( target - state.vy, -accel * dt, accel * dt );
        } else {
            state.vy -= 21 * dt;
        }
        const floor = cast( 0.72, DOWN, 12 )?.point.y ?? -Infinity;
        const headroom = cast( EYE, UP, 2 )?.distance ?? Infinity;
        let dy = state.vy * dt;
        if ( dy > 0 && dy > headroom - 0.22 ) {
            dy = Math.max( 0, headroom - 0.22 );
            state.vy = 0;
        }
        const snap = state.grounded && !state.flight ? 0.32 : 0;
        if ( state.vy <= 0 && feet.y + dy <= floor + snap && floor - feet.y < headroom - 0.1 ) {
            if ( !state.grounded && state.vy < -1.2 ) {
                const impact = Math.min( 1, -state.vy / 14 );
                sound.land( impact );
                effects.burst( feet, impact );
                compression = impact * 0.23;
                recovery = impact > 0.65 ? 0.32 : 0;
            }
            feet.y = floor;
            state.vy = 0;
            state.grounded = true;
            state.flight = state.hover = false;
        } else {
            state.grounded = false;
            feet.y += dy;
        }
        if ( up && feet.y - floor < 1.3 && Math.floor( time * 15 ) !== Math.floor( ( time - dt ) * 15 ) ) {
            effects.burst( new THREE.Vector3( feet.x, floor, feet.z ), 0.28 );
        }
    }

    function hazards( dt ) {
        const cell = state.cell;
        const clearance = feet.y - state.grid.y * CELL - LIQUID_Y;
        const above = cell?.liquidMesh && clearance < 1.6 && cast( 1, DOWN, 3, [ cell.liquidMesh ] );
        const touch = above && clearance < 0.025;
        // Let the player feel the heat on approach, before stepping in.
        const edge = cell?.liquidMesh && clearance < .85 ? .56 : 0;
        const danger = above ? THREE.MathUtils.clamp( 1 - clearance / 1.25, 0, 1 ) : edge;
        if ( danger > 0.55 && state.danger <= 0.55 || touch && state.heat===0 ) sound.beep( 420 );
        state.danger = danger;
        state.heat = THREE.MathUtils.clamp( state.heat + dt * ( touch ? 0.48 : -0.26 ), 0, 1 );
    }

    function update( dt, keys, time, reduced ) {
        const yaw = camera.rotation.y;
        state.heading = ( 360 - THREE.MathUtils.radToDeg( yaw ) % 360 ) % 360;
        const forward = Number( keys.has( "forward" ) ) - Number( keys.has( "back" ) );
        const side = Number( keys.has( "right" ) ) - Number( keys.has( "left" ) );
        const running = keys.has( "run" ) && ( forward || side ) && state.grounded;
        recovery = Math.max( 0, recovery - dt );
        const speed = ( recovery ? 1.8 : running ? 7.5 : state.flight ? 4.1 : 4.5 ) / Math.max( 1, Math.hypot( forward, side ) );
        const sin = Math.sin( yaw ), cos = Math.cos( yaw );
        velocity.x = approach( velocity.x, ( side * cos - forward * sin ) * speed, 14, dt );
        velocity.z = approach( velocity.z, ( -side * sin - forward * cos ) * speed, 14, dt );
        slide( "x", velocity.x * dt );
        slide( "z", velocity.z * dt );
        vertical( dt, keys, time );
        locate();
        hazards( dt );
        state.speed = velocity.length();
        const stride = state.grounded ? state.speed * dt / ( running ? 1.85 : 1.46 ) : 0;
        step += stride;
        if ( step >= 2 ) step -= 2;
        if ( Math.floor( step ) !== Math.floor( step - stride ) ) sound.footstep( !!running );
        compression = approach( compression, 0, 12, dt );
        sprint = approach( sprint, running && state.speed > 4 ? 1 : 0, 6, dt );
        const bob = Math.min( 1, state.speed / 4 ) * Number( state.grounded );
        camera.position.copy( feet ).y += EYE;
        if ( !reduced ) {
            const sway = Math.sin( step * Math.PI ) * bob * 0.027;
            camera.position.x += cos * sway - sin * sprint * 0.08;
            camera.position.z -= sin * sway + cos * sprint * 0.08;
            camera.position.y += Math.sin( time * 1.7 ) * 0.009 - compression
                - Math.cos( step * 2 * Math.PI ) * bob * 0.029 + Math.sin( time * 48 ) * state.spool * 0.006;
        }
        const fov = 72 + ( reduced ? 0 : sprint * 6 );
        if ( Math.abs( camera.fov - fov ) > 0.01 ) {
            camera.fov = fov;
            camera.updateProjectionMatrix();
        }
    }

    reset();
    return Object.assign( state, { update, reset, locate, checkpoint, stop: () => velocity.setScalar( 0 ) } );
}
