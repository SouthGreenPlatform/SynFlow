export function getOutGenomeNames(fileName) {
    if (!fileName.endsWith('.out')) return null;
    const baseName = fileName.slice(0, -4);
    const separator = baseName.lastIndexOf('_');
    if (separator === -1) return null;
    const reference = baseName.slice(0, separator);
    const query = baseName.slice(separator + 1);
    if (!reference || !query || reference !== reference.trim() || query !== query.trim() || reference === query) {
        return null;
    }
    return { reference, query };
}

export function splitSyriLine(line) {
    line = line.replace(/^\uFEFF/, '').replace(/\r$/, '');
    if (!line.trim() || /^\s*#/.test(line)) return null;
    return line.split('\t');
}

export async function validateSyriOut(file) {
    let buffer = '';
    let lineNumber = 0;
    let hasData = false;
    let reader;

    const validateLine = (line) => {
        lineNumber++;
        const parts = splitSyriLine(line);
        if (!parts) return;
        const invalid = (reason) => {
            throw new Error(`Invalid SyRI content at line ${lineNumber}: ${reason}`);
        };
        if (parts.length < 11) invalid('expected at least 11 tab-separated columns.');
        for (const [label, offset] of [['reference', 0], ['query', 5]]) {
            const chromosome = parts[offset];
            if (!chromosome.trim()) invalid(`${label} chromosome is empty.`);
            if (chromosome === '-') {
                if (parts[offset + 1] !== '-' || parts[offset + 2] !== '-') {
                    invalid(`absent ${label} chromosome must have "-" coordinates.`);
                }
            } else {
                for (const coordinate of [parts[offset + 1], parts[offset + 2]]) {
                    if (!/^\d+$/.test(coordinate) || !Number.isSafeInteger(Number(coordinate))) {
                        invalid(`${label} coordinates must be non-negative safe integers.`);
                    }
                }
            }
        }
        if (parts[0] === '-' && parts[5] === '-') invalid('both chromosomes are absent.');
        if (!parts[10].trim() || parts[10].trim() === '-') invalid('annotation is empty or "-".');
        hasData = true;
    };

    const consume = (text) => {
        buffer += text;
        let start = 0;
        let end;
        while ((end = buffer.indexOf('\n', start)) !== -1) {
            validateLine(buffer.slice(start, end));
            start = end + 1;
        }
        buffer = buffer.slice(start);
    };

    try {
        if (typeof file.stream === 'function') {
            reader = file.stream().getReader();
            const decoder = new TextDecoder();
            while (true) {
                const { done, value } = await reader.read();
                if (done) break;
                consume(decoder.decode(value, { stream: true }));
            }
            consume(decoder.decode());
        } else {
            consume(await file.text());
        }
        if (buffer.length) validateLine(buffer);
        if (!hasData) throw new Error('The file contains no SyRI data rows.');
    } catch (error) {
        if (reader) {
            try {
                await reader.cancel();
            } catch {
                // Preserve the original validation or read error if cancellation also fails.
            }
        }
        throw error instanceof Error ? error : new Error(String(error));
    } finally {
        if (reader) reader.releaseLock();
    }
}

export function nameOutFiles(files, namesByFile) {
    const seen = new Map();
    return Array.from(files, (file) => {
        const names = namesByFile.get(file);
        let fileName = file.name;
        if (names) {
            const reference = names.reference.trim();
            const query = names.query.trim();
            if (!/^[A-Za-z0-9.-]+$/.test(reference) || !/^[A-Za-z0-9.-]+$/.test(query)) {
                throw new Error(`Invalid genome names for "${file.name}". Use letters, numbers, dots or hyphens, without spaces or underscores.`);
            }
            if (reference === query) {
                throw new Error(`Reference and query genome names must differ for "${file.name}".`);
            }
            fileName = `${reference}_${query}.out`;
        }
        if (fileName.endsWith('.out')) {
            const previous = seen.get(fileName);
            if (previous) {
                throw new Error(`Cannot use "${fileName}" for both "${previous.name}" and "${file.name}": duplicate .out filename.`);
            }
            seen.set(fileName, file);
        }
        return fileName === file.name ? file : new File([file], fileName, {
            type: file.type,
            lastModified: file.lastModified,
        });
    });
}
