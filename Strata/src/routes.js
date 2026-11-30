import * as THREE from 'three';

// Route lines for the nearest system: a green line from every ship on a transfer to the point it is flying to, and a
// faint one from each docked ship to its station. Drawn over everything, redrawn every frame while switched on.
const MAX = 96;

export class Routes {
    constructor( scene ) {
        this.pos = new Float32Array( MAX * 2 * 3 ); this.col = new Float32Array( MAX * 2 * 3 );
        const geo = new THREE.BufferGeometry();
        geo.setAttribute( 'position', new THREE.BufferAttribute( this.pos, 3 ) );
        geo.setAttribute( 'color', new THREE.BufferAttribute( this.col, 3 ) );
        geo.setDrawRange( 0, 0 );
        this.geo = geo;
        this.line = new THREE.LineSegments( geo, new THREE.LineBasicMaterial( { vertexColors: true, transparent: true, opacity: 0.7, depthTest: false, depthWrite: false } ) );
        this.line.frustumCulled = false; this.line.renderOrder = 7; this.line.visible = false;
        scene.add( this.line );
        this.on = false;
    }

    toggle() {
        this.on = ! this.on;
        this.line.visible = this.on;
        return this.on;
    }

    update( sys ) {
        if ( ! this.on || ! sys ) { this.line.visible = false; return; }
        let n = 0;
        const add = ( a, b, r, g, bl ) => {
            if ( n >= MAX ) return;
            const o = n * 6;
            this.pos[ o ] = a.x; this.pos[ o + 1 ] = a.y; this.pos[ o + 2 ] = a.z; this.pos[ o + 3 ] = b.x; this.pos[ o + 4 ] = b.y; this.pos[ o + 5 ] = b.z;
            this.col[ o ] = this.col[ o + 3 ] = r; this.col[ o + 1 ] = this.col[ o + 4 ] = g; this.col[ o + 2 ] = this.col[ o + 5 ] = bl;
            n++;
        };
        for ( const s of sys.ships ) {
            if ( s.mode === 'transfer' ) add( s.group.position, s.target, 0.35, 1, 0.55 );
            else if ( s.mode === 'dock' && s.dockAt ) add( s.group.position, s.dockAt.group.position, 0.4, 0.6, 0.35 );
        }
        this.geo.setDrawRange( 0, n * 2 );
        this.geo.attributes.position.needsUpdate = true; this.geo.attributes.color.needsUpdate = true;
        this.line.visible = true;
    }
}
