import * as THREE from 'three';
import { World } from './world.js';
import { HEIGHT } from './blocks.js';
import { KINDS, surfaceAt, octavesFor, reliefOf, liquidLevelAt } from './planet.js';

export const BASE = 110;

export class Shell {
    constructor( scene, pool, seed, radius, body = null, dir = null ) {
        this.body = body;
        this.group = new THREE.Group();
        let terrain = null;
        if ( body ) {
            const up = dir.clone().normalize();
            const ref = Math.abs( up.y ) < 0.9 ? new THREE.Vector3( 0, 1, 0 ) : new THREE.Vector3( 1, 0, 0 );
            const u = new THREE.Vector3().crossVectors( ref, up ).normalize();
            const w = new THREE.Vector3().crossVectors( u, up );
            const k = KINDS[ body.kind ], reach = radius * 16 + 40;
            this.R0 = surfaceAt( body.kind, k, up.toArray(), body.seed, body.radius, octavesFor( body.radius, 8 ) ).r;
            let rMin = this.R0, rMax = this.R0;
            const d = new THREE.Vector3();
            for ( let i = -4; i <= 4; i++ ) for ( let j = -4; j <= 4; j++ ) {
                d.copy( up ).multiplyScalar( body.radius ).addScaledVector( u, i / 4 * reach ).addScaledVector( w, j / 4 * reach ).normalize();
                const r = surfaceAt( body.kind, k, d.toArray(), body.seed, body.radius, octavesFor( body.radius, 6 ) ).r * d.dot( up );
                if ( r < rMin ) rMin = r;
                if ( r > rMax ) rMax = r;
            }
            const seaR = k.sea ? body.radius + k.seaLevel * reliefOf( k, body.radius ) : 0;
            // A sea only lowers the origin if it is near enough to show inside the ring.
            if ( seaR && seaR < rMin ) rMin = Math.max( seaR, rMin - 60 );
            this.zero = rMin - 30;
            if ( rMax - this.zero > HEIGHT - 14 ) this.zero = ( rMin + rMax ) / 2 - ( HEIGHT - 14 ) / 2;
            this.base = this.R0 - this.zero;
            this.up = up;
            this.group.quaternion.setFromRotationMatrix( new THREE.Matrix4().makeBasis( u, up, w ) );
            this.group.position.copy( up ).multiplyScalar( this.zero );
            terrain = { planet: body.kind, radius: body.radius, seed: body.seed, zero: this.zero, up: up.toArray(), u: u.toArray(), w: w.toArray() };
            body.group.add( this.group );
        } else scene.add( this.group );
        this.group.updateWorldMatrix( true, false );
        this.world = new World( this.group, pool, seed, radius, terrain );
        this.seaLevel = terrain && KINDS[ body.kind ].sea ? Math.round( body.radius + KINDS[ body.kind ].seaLevel * reliefOf( KINDS[ body.kind ], body.radius ) - this.zero ) : null;
    }

    get planet() {
        return !! this.body;
    }

    // The liquid surface height (shell y) at a shell-local position: a lake's line inside its disc, else the sea.
    liquidY( local ) {
        if ( ! this.body ) return null;
        const k = KINDS[ this.body.kind ];
        const d = this.body.group.worldToLocal( this.toWorld( local ) ).normalize();
        const level = liquidLevelAt( k, [ d.x, d.y, d.z ], this.body.seed );
        if ( level === null ) return null;
        const r = this.body.radius + level * reliefOf( k, this.body.radius );
        return Math.round( r * d.dot( this.up ) - this.zero );
    }

    toWorld( local, out = new THREE.Vector3() ) {
        this.group.updateWorldMatrix( true, false );
        return out.copy( local ).applyMatrix4( this.group.matrixWorld );
    }

    toLocal( world, out = new THREE.Vector3() ) {
        this.group.updateWorldMatrix( true, false );
        return out.copy( world ).applyMatrix4( this.group.matrixWorld.clone().invert() );
    }

    // Free space has no up of its own: on leaving a world the frame you had is kept (`freeQ`), so the view does
    // not roll level to anything once you are clear; arriving at a world still realigns to its ground.
    quaternion( out = new THREE.Quaternion() ) {
        if ( this.freeQ ) return out.copy( this.freeQ );
        return this.localQ( out );
    }

    // The frame positions and velocity are expressed in (the group's own), whatever the look frame.
    localQ( out = new THREE.Quaternion() ) {
        this.group.updateWorldMatrix( true, false );
        return this.group.getWorldQuaternion( out );
    }

    originWorld( out = new THREE.Vector3() ) {
        return this.toWorld( new THREE.Vector3( 0, this.base, 0 ), out );
    }

    dispose() {
        this.world.dispose();
        this.group.removeFromParent();
    }
}

export const INTERIOR = {
    small:   { W: 14, H: 4, L: 40 },
    medium:  { W: 24, H: 5, L: 80 },
    capital: { W: 40, H: 6, L: 150 },
    station: { R: 90, H: 5 },
};

export class InteriorShell {
    constructor( pool, seed, vessel ) {
        this.vessel = vessel;
        this.interior = true;
        this.group = new THREE.Group();
        const cls = vessel.cls || 'station', dims = INTERIOR[ cls ];
        this.dims = dims;
        if ( cls === 'station' ) {
            this.group.position.set( 0, -dims.H / 2, 0 );
            this.spawn = new THREE.Vector3( 0.5, 1.01, 3.5 );
            this.door = new THREE.Vector3( 0.5, 1, 0.5 );
            this.ring = 8;
        } else {
            this.group.position.set( -dims.W / 2, -dims.H / 2, -dims.L / 2 );
            this.spawn = new THREE.Vector3( dims.W - 3.5, 1.01, Math.floor( dims.L / 2 ) + 0.5 );
            this.door = new THREE.Vector3( dims.W - 0.5, 1, Math.floor( dims.L / 2 ) + 0.5 );
            this.ring = 6;
        }
        vessel.group.add( this.group );
        this.group.updateWorldMatrix( true, false );
        this.world = new World( this.group, pool, seed, this.ring, { interior: true, cls, seed: vessel.seed } );
        this.seaLevel = null;
    }

    get planet() { return false; }

    toWorld( local, out = new THREE.Vector3() ) {
        this.group.updateWorldMatrix( true, false );
        return out.copy( local ).applyMatrix4( this.group.matrixWorld );
    }

    toLocal( world, out = new THREE.Vector3() ) {
        this.group.updateWorldMatrix( true, false );
        return out.copy( world ).applyMatrix4( this.group.matrixWorld.clone().invert() );
    }

    quaternion( out = new THREE.Quaternion() ) {
        this.group.updateWorldMatrix( true, false );
        return this.group.getWorldQuaternion( out );
    }

    localQ( out ) { return this.quaternion( out ); }

    dispose() {
        this.world.dispose();
        this.group.removeFromParent();
    }
}

export class RockFrame {
    constructor( rock, worldPos ) {
        this.rock = rock;
        this.radial = true;
        this.group = rock.frame;
        this.q = new THREE.Quaternion();
        this.ref = new THREE.Vector3( 1, 0, 0 );
        this.world = { loaded: () => true, top: () => 0, biome: () => -1, stats: { loaded: 1, pending: 0 }, block: () => 0, radius: 1 };
        this.seaLevel = null;
        const pr = this.group.worldToLocal( worldPos.clone() );
        this.orient( pr );
    }

    get planet() { return false; }

    orient( pr ) {
        const up = pr.clone().normalize();
        if ( up.lengthSq() < 0.5 ) up.set( 0, 1, 0 );
        this.ref.addScaledVector( up, -this.ref.dot( up ) );
        if ( this.ref.lengthSq() < 1e-6 ) this.ref.set( up.y, up.z, up.x ).cross( up );
        this.ref.normalize();
        const zAxis = new THREE.Vector3().crossVectors( this.ref, up );
        this.q.setFromRotationMatrix( new THREE.Matrix4().makeBasis( this.ref, up, zAxis ) );
        this.up = up;
    }

    toWorld( local, out = new THREE.Vector3() ) {
        this.group.updateWorldMatrix( true, false );
        return out.copy( local ).applyQuaternion( this.q ).applyMatrix4( this.group.matrixWorld );
    }

    toLocal( world, out = new THREE.Vector3() ) {
        this.group.updateWorldMatrix( true, false );
        return out.copy( world ).applyMatrix4( this.group.matrixWorld.clone().invert() ).applyQuaternion( this.q.clone().invert() );
    }

    quaternion( out = new THREE.Quaternion() ) {
        this.group.updateWorldMatrix( true, false );
        return this.group.getWorldQuaternion( out ).multiply( this.q );
    }

    localQ( out ) { return this.quaternion( out ); }

    solidAtLocal( p ) {
        const pr = p.clone().applyQuaternion( this.q ), r = this.rock, n = r.size, v = r.voxel;
        const ix = Math.floor( pr.x / v + n / 2 ), iy = Math.floor( pr.y / v + n / 2 ), iz = Math.floor( pr.z / v + n / 2 );
        if ( ix < 0 || iy < 0 || iz < 0 || ix >= n || iy >= n || iz >= n ) return false;
        return !! r.vol[ ( ix * n + iy ) * n + iz ];
    }

    retarget( pos ) {
        const pr = pos.clone().applyQuaternion( this.q );
        this.orient( pr );
        pos.copy( pr ).applyQuaternion( this.q.clone().invert() );
        return pr.length();
    }

    dispose() {}
}
