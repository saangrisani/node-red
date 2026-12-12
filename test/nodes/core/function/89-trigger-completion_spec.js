const assert = require('assert');
const EventEmitter = require('events');
const sinon = require('sinon');
const triggerNode = require('nr-test-utils').require('@node-red/nodes/core/function/89-trigger.js');

describe('Trigger delayed completion boundaries', function() {
    let clock;
    beforeEach(function() { clock = sinon.useFakeTimers(); });
    afterEach(function() { clock.restore(); });

    function createNode(config, evaluate) {
        let constructor;
        triggerNode({
            util: {
                getMessageProperty: (msg,key) => msg[key],
                cloneMessage: value => value === undefined ? value : JSON.parse(JSON.stringify(value)),
                evaluateNodeProperty: evaluate || ((value,type,node,msg,callback) => callback(null,value))
            },
            nodes: {
                createNode(node) {
                    const events = new EventEmitter();
                    node.on = events.on.bind(events);
                    node.emit = events.emit.bind(events);
                    node.status = sinon.spy();
                    node.error = sinon.spy();
                },
                registerType(type,implementation) { constructor = implementation; }
            }
        });
        return Reflect.construct(constructor, [Object.assign({duration: 100, units: 'ms', op1type: 'nul',
            op2type: 'str', op2: 'finished', outputs: 2},config)]);
    }

    [false,true].forEach(extend => {
        it('routes second output and preserves cleanup ordering, extend=' + extend, async function() {
            const node = createNode({extend});
            const snapshots = [];
            const send = value => snapshots.push({value, active: Object.keys(node.topics).length});
            node.emit('input', {payload: 'first'}, send, sinon.spy());
            await clock.tickAsync(0);
            if (extend) {
                await clock.tickAsync(50);
                node.emit('input', {payload: 'latest'}, send, sinon.spy());
                await clock.tickAsync(0);
            }
            await clock.tickAsync(100);
            assert.strictEqual(snapshots.length, 1);
            assert.strictEqual(snapshots[0].value[0], null);
            assert.strictEqual(snapshots[0].value[1].payload, 'finished');
            // Normal mode sends before cleanup; extended mode cleans up first.
            assert.strictEqual(snapshots[0].active, extend ? 0 : 1);
            assert.strictEqual(Object.keys(node.topics).length, 0);
            node.emit('close');
        });

        it('keeps async evaluation errors on the node error path, extend=' + extend, async function() {
            const failure = new Error('context unavailable');
            let evaluations = 0;
            const node = createNode({extend,op2type:'global'}, (value,type,node,msg,callback) => {
                evaluations++;
                setTimeout(() => callback(evaluations === 1 ? null : failure,'finished'),5);
            });
            const send = sinon.spy();
            node.emit('input', {payload:'first'},send,sinon.spy());
            await clock.tickAsync(10);
            if (extend) {
                node.emit('input', {payload:'latest'},send,sinon.spy());
                await clock.tickAsync(0);
            }
            await clock.tickAsync(110);
            assert.strictEqual(send.callCount,0);
            assert.strictEqual(node.error.callCount,1);
            assert.strictEqual(node.error.firstCall.args[0],failure);
            node.emit('close');
        });
    });

    it('does not send a delayed message after reset or close', async function() {
        for (const action of ['reset','close']) {
            const node = createNode({});
            const send = sinon.spy();
            node.emit('input',{payload:'first'},send,sinon.spy());
            await clock.tickAsync(10);
            if (action === 'reset') { node.emit('input',{reset:true},send,sinon.spy()); }
            else { node.emit('close'); }
            await clock.tickAsync(200);
            assert.strictEqual(send.callCount,0);
            assert.strictEqual(Object.keys(node.topics).length,0);
            node.emit('close');
        }
    });
});
