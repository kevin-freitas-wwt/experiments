( function() {
    const FM1 = window.FM1 = window.FM1 || {};
    const RATE = 48000;
    const WORKLET = [
        'class Out extends AudioWorkletProcessor {',
        '    constructor() {',
        '        super();',
        '        this.q = [];',
        '        this.pos = 0;',
        '        this.port.onmessage = ( e ) => { if ( this.q.length < 40 ) this.q.push( e.data ); };',
        '    }',
        '    process( inputs, outputs ) {',
        '        const l = outputs[ 0 ][ 0 ];',
        '        const r = outputs[ 0 ][ 1 ] || l;',
        '        for ( let i = 0; i < l.length; i++ ) {',
        '            const b = this.q[ 0 ];',
        '            if ( !b ) { l[ i ] = r[ i ] = 0; continue; }',
        '            l[ i ] = b[ this.pos ] / 32768;',
        '            r[ i ] = b[ this.pos + 1 ] / 32768;',
        '            this.pos += 2;',
        '            if ( this.pos >= b.length ) { this.q.shift(); this.pos = 0; }',
        '        }',
        '        return true;',
        '    }',
        '}',
        'registerProcessor( "fm1-out", Out );'
    ].join( '\n' );

    // Plays the I2S output blocks through an AudioWorklet; must be created from a user gesture.
    FM1.createAudio = async function() {
        const ctx = new AudioContext( { sampleRate: RATE } );
        const url = URL.createObjectURL( new Blob( [ WORKLET ], { type: 'text/javascript' } ) );
        await ctx.audioWorklet.addModule( url );
        const node = new AudioWorkletNode( ctx, 'fm1-out', { outputChannelCount: [ 2 ] } );
        const gain = ctx.createGain();
        node.connect( gain ).connect( ctx.destination );
        return {
            push: function( pcm ) { node.port.postMessage( pcm, [ pcm.buffer ] ); },
            volume: function( v ) { gain.gain.value = v; },
            close: function() { ctx.close(); }
        };
    };
} )();
