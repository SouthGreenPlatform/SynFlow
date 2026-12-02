import test from 'node:test';
import assert from 'node:assert/strict';
import { getOutGenomeNames, validateSyriOut, nameOutFiles } from '../src/js/out-import.mjs';

const columns = ['chr1', '1', '1000', '-', '-', 'chrA', '1', '1000', 'SYN1', '-', 'SYN', '-'];
const syriLine = (changes = {}) => columns.map((value, index) => changes[index] ?? value).join('\t');

function chunkedFile(content, chunkSize) {
    const bytes = new TextEncoder().encode(content);
    return new class extends File {
        stream() {
            let offset = 0;
            return new ReadableStream({
                pull(controller) {
                    if (offset === bytes.length) {
                        controller.close();
                        return;
                    }
                    const end = Math.min(offset + chunkSize, bytes.length);
                    controller.enqueue(bytes.subarray(offset, end));
                    offset = end;
                },
            });
        }
    }([content], 'result.out');
}

test('loads a valid misnamed comparison without changing its original bytes or metadata', async () => {
    const content = `${syriLine()}\n`;
    const original = new File([content], 'result.out', { type: 'text/plain', lastModified: 123456 });
    await validateSyriOut(original);
    const [renamed] = nameOutFiles([original], new Map([[original, { reference: 'reference', query: 'query' }]]));
    assert.equal(renamed.name, 'reference_query.out');
    assert.equal(await renamed.text(), content);
    assert.equal(renamed.type, original.type);
    assert.equal(renamed.lastModified, original.lastModified);
    assert.equal(original.name, 'result.out');
    assert.equal(await original.text(), content);
});

test('detects missing or unusable genome names while retaining the comparison direction', () => {
    for (const name of ['result.out', '_query.out', 'ref_.out', 'same_same.out', ' ref_query.out', 'ref_ query.out', 'ref_query .out', 'ref_query.OUT']) {
        assert.equal(getOutGenomeNames(name), null, name);
    }
    assert.deepEqual(getOutGenomeNames('Zebra_Apple.out'), { reference: 'Zebra', query: 'Apple' });
    assert.deepEqual(getOutGenomeNames('foo_bar.out'), { reference: 'foo', query: 'bar' });
    assert.deepEqual(getOutGenomeNames('ref_genome_query.out'), { reference: 'ref_genome', query: 'query' });
});

test('rejects empty files and malformed data with the physical line number', async () => {
    for (const content of ['', ' \r\n\uFEFF# comment\r\n  # another']) {
        await assert.rejects(validateSyriOut(new File([content], 'result.out')), /contains no SyRI data rows/);
    }
    const invalidRows = [
        'chr1\t1\t2\tchr2\t3\t4',
        syriLine().replaceAll('\t', ' '),
        syriLine({ 0: '' }),
        syriLine({ 5: ' ' }),
        syriLine({ 1: '' }),
        syriLine({ 2: 'NaN' }),
        syriLine({ 6: '-1' }),
        syriLine({ 7: '1.5' }),
        syriLine({ 1: '9007199254740992' }),
        syriLine({ 0: '-', 1: '-', 2: '1' }),
        syriLine({ 5: '-', 6: '0', 7: '-' }),
        syriLine({ 0: '-', 1: '-', 2: '-', 5: '-', 6: '-', 7: '-' }),
        syriLine({ 10: '' }),
        syriLine({ 10: '-' }),
    ];
    for (const row of invalidRows) {
        await assert.rejects(validateSyriOut(new File([row], 'result.out')), /Invalid SyRI content at line 1:/, row);
    }
    const lateError = `# header\n${syriLine()}\n\n${syriLine()}\nbad\n`;
    await assert.rejects(validateSyriOut(chunkedFile(lateError, 7)), /line 5: expected at least 11 tab-separated columns/);
});

test('accepts real SyRI variants across UTF-8 chunks, CRLF and an unterminated final line', async () => {
    const rows = [
        syriLine({ 0: '-', 1: '-', 2: '-', 10: 'NOTAL' }),
        syriLine({ 5: '-', 6: '-', 7: '-', 10: 'NOTAL' }),
        syriLine({ 1: '0', 2: '0', 6: '7', 7: '7', 10: 'SNP' }),
        syriLine({ 6: '1000', 7: '1', 10: 'INV' }),
        syriLine({ 10: 'SYN2' }),
        columns.slice(0, 11).join('\t'),
        `${syriLine({ 0: 'chrÉ', 5: 'chrÅ' })}\textra`,
    ];
    const content = `\uFEFF  # header\r\n\r\n${rows.join('\r\n')}`;
    const file = chunkedFile(content, 1);
    await validateSyriOut(file);
    const [renamed] = nameOutFiles([file], new Map([[file, { reference: 'A', query: 'B' }]]));
    assert.deepEqual(new Uint8Array(await renamed.arrayBuffer()), new TextEncoder().encode(content));
    await assert.rejects(validateSyriOut(chunkedFile(`${content}\r\n${syriLine({ 7: 'bad' })}`, 1)), /line 10: query coordinates/);
});

test('supports text-only file readers without accepting a malformed final row', async () => {
    const file = new File([syriLine()], 'result.out');
    Object.defineProperty(file, 'stream', { value: undefined });
    await validateSyriOut(file);
    const bad = new File([`${syriLine()}\nbad`], 'result.out');
    Object.defineProperty(bad, 'stream', { value: undefined });
    await assert.rejects(validateSyriOut(bad), /line 2: expected at least 11/);
});

test('propagates read failures rather than falling back to valid text', async () => {
    const failure = new Error('The selected file is no longer readable.');
    let source;
    const file = new class extends File {
        stream() {
            let first = true;
            source = new ReadableStream({
                pull(controller) {
                    if (first) {
                        first = false;
                        controller.enqueue(new TextEncoder().encode(`${syriLine()}\n`));
                    } else {
                        controller.error(failure);
                    }
                },
            });
            return source;
        }
    }([syriLine()], 'result.out');
    await assert.rejects(validateSyriOut(file), (error) => error === failure);
    assert.equal(source.locked, false);
});

test('names distinct files with the same source name independently and preserves annexes', async () => {
    const first = new File([syriLine()], 'result.out');
    const second = new File([syriLine({ 0: 'chrA', 5: 'chrZ' })], 'result.out');
    const bed = new File(['chr1\t1\t10\tgeneA'], 'A.bed');
    const files = nameOutFiles([first, second, bed], new Map([
        [first, { reference: 'A', query: 'B' }],
        [second, { reference: 'B', query: 'C' }],
    ]));
    assert.deepEqual(files.map((file) => file.name), ['A_B.out', 'B_C.out', 'A.bed']);
    assert.equal(await files[0].text(), await first.text());
    assert.equal(await files[1].text(), await second.text());
    assert.equal(files[2], bed);
});

test('rejects invalid assigned names and every exact comparison collision', () => {
    const first = new File([syriLine()], 'first.out');
    const second = new File([syriLine()], 'second.out');
    const existing = new File([syriLine()], 'A_B.out');
    for (const reference of ['', ' ', 'A_A', 'A B', 'A/B', 'A\\B']) {
        assert.throws(() => nameOutFiles([first], new Map([[first, { reference, query: 'B' }]])), /Invalid genome names/);
        assert.throws(() => nameOutFiles([first], new Map([[first, { reference: 'A', query: reference }]])), /Invalid genome names/);
    }
    assert.throws(() => nameOutFiles([first], new Map([[first, { reference: 'A', query: ' A ' }]])), /must differ/);
    const names = { reference: 'A', query: 'B' };
    assert.throws(() => nameOutFiles([first, second], new Map([[first, names], [second, names]])), /both "first.out" and "second.out"/);
    assert.throws(() => nameOutFiles([existing, first], new Map([[first, names]])), /both "A_B.out" and "first.out"/);
    assert.throws(() => nameOutFiles([existing, new File([], 'A_B.out')], new Map()), /duplicate .out filename/);
    assert.equal(nameOutFiles([existing], new Map())[0], existing);
    assert.equal(nameOutFiles([existing], new Map([[existing, { reference: ' A ', query: 'B ' }]]))[0], existing);
});
