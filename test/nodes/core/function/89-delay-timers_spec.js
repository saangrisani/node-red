const assert = require('assert');
const EventEmitter = require('events');
const sinon = require('sinon');
const delayNode = require('nr-test-utils').require('@node-red/nodes/core/function/89-delay.js');

describe('Delay timer lifecycle', function() {
    let clock;
    beforeEach(function() { clock = sinon.useFakeTimers(); });
    afterEach(function() { clock.restore(); });

    function createNode(mode) {
        let constructor;
        const RED = {
            settings: {},
            nodes: {
                createNode(node) {
                    const events = new EventEmitter();
                    node.on = events.on.bind(events);
                    node.emit = events.emit.bind(events);
                    node.status = sinon.spy();
                    node.debug = sinon.spy();
                },
                registerType(type, implementation) { constructor = implementation; }
            }
        };
        delayNode(RED);
        return Reflect.construct(constructor, [{pauseType: mode, timeout: 100, timeoutUnits: 'milliseconds',
            randomFirst: 100, randomLast: 100, randomUnits: 'milliseconds'}]);
    }

    ['delay', 'delayv', 'random'].forEach(mode => {
        it(mode + ' expires once and removes its pending timer', function() {
            const node = createNode(mode);
            const msg = {_msgid: 'message', payload: 42};
            const send = sinon.spy();
            const done = sinon.spy();
            node.emit('input', msg, send, done);
            assert.strictEqual(node.idList.length, 1);
            clock.tick(99);
            assert.strictEqual(send.callCount, 0);
            clock.tick(1);
            assert.strictEqual(send.firstCall.args[0], msg);
            assert.strictEqual(send.callCount, 1);
            assert.strictEqual(done.callCount, 1);
            assert.strictEqual(node.idList.length, 0);
            clock.tick(200);
            assert.strictEqual(done.callCount, 1);
            node.emit('close');
        });

        ['reset', 'close', 'flush'].forEach(action => {
            it(mode + ' preserves completion counts on ' + action, function() {
                const node = createNode(mode);
                const send = sinon.spy();
                const done = sinon.spy();
                const controlDone = sinon.spy();
                node.emit('input', {_msgid: 'message', payload: 42}, send, done);
                if (action === 'close') {
                    node.emit('close');
                } else {
                    node.emit('input', {_msgid: 'control', [action]: 1}, sinon.spy(), controlDone);
                }
                assert.strictEqual(done.callCount, 1);
                assert.strictEqual(send.callCount, action === 'flush' ? 1 : 0);
                assert.strictEqual(node.idList.length, 0);
                if (action !== 'close') {
                    // Preserve the existing short-flush control message convention.
                    assert.strictEqual(controlDone.callCount, action === 'flush' ? 2 : 1);
                }
                clock.tick(200);
                assert.strictEqual(done.callCount, 1);
                node.emit('close');
            });
        });
    });
});
