/*
 * Formula engine for the spreadsheet: reads a formula once into tokens and works out its value.
 * It never runs the formula as JavaScript.
 *
 * FormulaEngine.evaluate(formulaWithoutEquals, { rows, cols, getValue(row, col) })
 * returns a number or text, or an error code such as #DIV/0!.
 *
 * FormulaEngine.shift(formula, rows, cols) moves the cell references for a formula that is
 * filled into another cell. Parts anchored with $ stay.
 */
window.FormulaEngine = (() => {
    const ERRORS = ['#CYCLE!', '#DIV/0!', '#ERROR', '#N/A', '#NAME?', '#NUM!', '#REF!', '#VALUE!'];

    class FormulaError extends Error {
        constructor(code) {
            super(code);
            this.code = code;
        }
    }
    const fail = (code) => { throw new FormulaError(code); };

    // -------- READING THE FORMULA --------
    const TOKENS = [
        ['space', /\s+/y],
        ['text', /"((?:[^"]|"")*)"/y],
        ['number', /(?:\d+\.?\d*|\.\d+)(?:E[+-]?\d+)?/iy],
        ['ref', /\$?([A-Z]{1,3})\$?(\d+)(?![A-Z0-9_(])/iy],
        ['name', /[A-Z_][A-Z0-9_.]*/iy],
        ['error', /#REF!/y],
        ['op', /<>|<=|>=|[-+*/^&=<>%(),:]/y]
    ];

    function tokenize(source) {
        const tokens = [];
        let position = 0;
        while (position < source.length) {
            let match = null;
            for (const [type, pattern] of TOKENS) {
                pattern.lastIndex = position;
                match = pattern.exec(source);
                if (!match) continue;
                if (type === 'text') tokens.push({ type, value: match[1].replace(/""/g, '"') });
                else if (type === 'ref') tokens.push({ type, row: Number(match[2]) - 1, col: columnIndex(match[1]) });
                else if (type !== 'space') tokens.push({ type, value: match[0] });
                position = pattern.lastIndex;
                break;
            }
            if (!match) fail('#ERROR');
        }
        return tokens;
    }

    function columnIndex(letters) {
        return [...letters.toUpperCase()].reduce((total, letter) => total * 26 + letter.charCodeAt(0) - 64, 0) - 1;
    }

    // -------- VALUES --------
    // What a formula sees in a cell. A cell that holds an error passes that error on.
    function cellValue(value) {
        if (value === null || value === undefined) return '';
        if (typeof value !== 'string') return value;
        if (ERRORS.includes(value)) fail(value);
        // Imported sheets can hold numbers as text; codes such as 007 stay text
        const number = /^0\d/.test(value) ? null : asNumber(value);
        return number === null ? value : number;
    }

    // The number a value stands for, or null. Blank cells are not numbers here.
    function asNumber(value) {
        if (typeof value === 'number') return value;
        if (typeof value === 'boolean') return Number(value);
        if (typeof value !== 'string' || value.trim() === '') return null;
        const number = Number(value);
        return Number.isFinite(number) ? number : null;
    }

    function toNumber(value) {
        if (value === '') return 0;
        const number = asNumber(value);
        return number === null ? fail('#VALUE!') : number;
    }

    function toText(value) {
        return typeof value === 'boolean' ? String(value).toUpperCase() : String(value);
    }

    function toBoolean(value) {
        if (typeof value === 'string' && /^(true|false)$/i.test(value)) return value.toLowerCase() === 'true';
        return toNumber(value) !== 0;
    }

    // Removes binary rounding noise, so 0.1+0.2 is 0.3
    const tidy = (number) => Number(number.toPrecision(15));

    function compare(left, right) {
        const blankAs = (value, other) => value === '' && typeof other === 'number' ? 0 : value;
        const a = blankAs(left, right);
        const b = blankAs(right, left);
        if (typeof a === 'number' && typeof b === 'number') return tidy(a) - tidy(b);
        // Numbers sort before text
        if (typeof a === 'number' || typeof b === 'number') return typeof a === 'number' ? -1 : 1;
        const x = toText(a).toLowerCase();
        const y = toText(b).toLowerCase();
        return x === y ? 0 : x < y ? -1 : 1;
    }

    const COMPARISONS = {
        '=': (order) => order === 0,
        '<>': (order) => order !== 0,
        '<': (order) => order < 0,
        '>': (order) => order > 0,
        '<=': (order) => order <= 0,
        '>=': (order) => order >= 0
    };

    function roundWith(method, value, places) {
        const scale = 10 ** Math.trunc(places);
        const rounded = method(tidy(Math.abs(value) * scale)) / scale;
        return tidy(Math.sign(value) * rounded);
    }

    // The test in COUNTIF and SUMIF: a value, or text such as ">50"
    function matcher(criteria) {
        const match = typeof criteria === 'string' ? criteria.match(/^(<>|<=|>=|[<>=])(.*)$/) : null;
        const operator = match ? match[1] : '=';
        const text = match ? match[2].trim() : criteria;
        const number = asNumber(text);
        const target = number === null ? text : number;
        return (value) => {
            if (typeof target === 'number' && typeof value !== 'number') return operator === '<>';
            return COMPARISONS[operator](compare(value, target));
        };
    }

    // -------- FUNCTIONS --------
    // Ranges arrive as { range: [[row values], ...] }; everything else as a single value
    const cellsOf = (arg) => arg && arg.range ? arg.range.flat() : [arg];
    const single = (arg) => {
        if (!arg || !arg.range) return arg;
        return arg.range.length === 1 && arg.range[0].length === 1 ? arg.range[0][0] : fail('#VALUE!');
    };
    const rangeOf = (arg) => arg && arg.range ? arg.range : [[arg]];

    // Text inside a range is skipped; text typed as an argument must be a number
    const numbersIn = (args) => args.flatMap(arg => arg && arg.range
        ? cellsOf(arg).filter(value => typeof value === 'number')
        : [toNumber(arg)]);
    const sum = (numbers) => numbers.reduce((total, number) => total + number, 0);
    const average = (numbers) => numbers.length ? sum(numbers) / numbers.length : fail('#DIV/0!');

    function pickMatching(range, criteria, results) {
        const matches = matcher(single(criteria));
        const picked = cellsOf(results || range);
        return cellsOf(range).map((value, index) => matches(value) ? picked[index] : '')
            .filter(value => typeof value === 'number');
    }

    function position(values, wanted) {
        const index = values.findIndex(value => value !== '' && compare(value, wanted) === 0);
        return index === -1 ? fail('#N/A') : index;
    }

    // name: [fewest arguments, most arguments, function]
    const FUNCTIONS = {
        SUM: [1, Infinity, (...args) => sum(numbersIn(args))],
        PRODUCT: [1, Infinity, (...args) => numbersIn(args).reduce((total, number) => total * number, 1)],
        AVERAGE: [1, Infinity, (...args) => average(numbersIn(args))],
        MIN: [1, Infinity, (...args) => numbersIn(args).reduce((a, b) => a === null ? b : Math.min(a, b), null) ?? 0],
        MAX: [1, Infinity, (...args) => numbersIn(args).reduce((a, b) => a === null ? b : Math.max(a, b), null) ?? 0],
        COUNT: [1, Infinity, (...args) => args.flatMap(cellsOf).filter(value => typeof value === 'number').length],
        COUNTA: [1, Infinity, (...args) => args.flatMap(cellsOf).filter(value => value !== '').length],
        COUNTIF: [2, 2, (range, criteria) => cellsOf(range).filter(matcher(single(criteria))).length],
        SUMIF: [2, 3, (range, criteria, results) => sum(pickMatching(range, criteria, results))],
        AVERAGEIF: [2, 3, (range, criteria, results) => average(pickMatching(range, criteria, results))],

        POWER: [2, 2, (base, power) => toNumber(single(base)) ** toNumber(single(power))],
        SQRT: [1, 1, (value) => Math.sqrt(toNumber(single(value)))],
        ABS: [1, 1, (value) => Math.abs(toNumber(single(value)))],
        INT: [1, 1, (value) => Math.floor(toNumber(single(value)))],
        MOD: [2, 2, (value, divisor) => {
            const by = toNumber(single(divisor));
            if (by === 0) fail('#DIV/0!');
            const number = toNumber(single(value));
            return number - by * Math.floor(number / by);
        }],
        ROUND: [1, 2, (value, places = 0) => roundWith(Math.round, toNumber(single(value)), toNumber(single(places)))],
        ROUNDUP: [1, 2, (value, places = 0) => roundWith(Math.ceil, toNumber(single(value)), toNumber(single(places)))],
        ROUNDDOWN: [1, 2, (value, places = 0) => roundWith(Math.floor, toNumber(single(value)), toNumber(single(places)))],

        CONCAT: [1, Infinity, (...args) => args.flatMap(cellsOf).map(toText).join('')],
        LEFT: [1, 2, (text, count = 1) => toText(single(text)).slice(0, Math.max(0, toNumber(single(count))))],
        RIGHT: [1, 2, (text, count = 1) => {
            const value = toText(single(text));
            return value.slice(Math.max(0, value.length - Math.max(0, toNumber(single(count)))));
        }],
        MID: [3, 3, (text, start, count) => {
            const from = toNumber(single(start)) - 1;
            return from < 0 ? fail('#VALUE!') : toText(single(text)).slice(from, from + Math.max(0, toNumber(single(count))));
        }],
        LEN: [1, 1, (text) => toText(single(text)).length],
        UPPER: [1, 1, (text) => toText(single(text)).toUpperCase()],
        LOWER: [1, 1, (text) => toText(single(text)).toLowerCase()],
        TRIM: [1, 1, (text) => toText(single(text)).trim().replace(/ +/g, ' ')],

        AND: [1, Infinity, (...args) => args.flatMap(cellsOf).filter(value => value !== '').every(toBoolean)],
        OR: [1, Infinity, (...args) => args.flatMap(cellsOf).filter(value => value !== '').some(toBoolean)],
        XOR: [1, Infinity, (...args) => args.flatMap(cellsOf).filter(value => value !== '').filter(toBoolean).length % 2 === 1],
        NOT: [1, 1, (value) => !toBoolean(single(value))],

        VLOOKUP: [3, 4, (wanted, table, column) => {
            const rows = rangeOf(table);
            const index = toNumber(single(column)) - 1;
            if (!(index >= 0 && index < rows[0].length)) fail('#REF!');
            return rows[position(rows.map(row => row[0]), single(wanted))][index];
        }],
        HLOOKUP: [3, 4, (wanted, table, row) => {
            const rows = rangeOf(table);
            const index = toNumber(single(row)) - 1;
            if (!(index >= 0 && index < rows.length)) fail('#REF!');
            return rows[index][position(rows[0], single(wanted))];
        }],
        XLOOKUP: [3, 3, (wanted, lookup, results) => {
            const values = cellsOf(results);
            const index = position(cellsOf(lookup), single(wanted));
            return index < values.length ? values[index] : fail('#REF!');
        }],
        MATCH: [2, 3, (wanted, lookup) => position(cellsOf(lookup), single(wanted)) + 1],
        INDEX: [2, 3, (table, row, column) => {
            const rows = rangeOf(table);
            let r = toNumber(single(row)) - 1;
            let c = column === undefined ? 0 : toNumber(single(column)) - 1;
            if (column === undefined && rows.length === 1) [r, c] = [0, r];
            return rows[r] && rows[r][c] !== undefined ? rows[r][c] : fail('#REF!');
        }]
    };
    FUNCTIONS.CONCATENATE = FUNCTIONS.CONCAT;

    // These work out only the branch they need, so =IF(B1=0,"",A1/B1) has no error
    const LAZY_FUNCTIONS = {
        IF: [2, 3, (test, yes, no) => toBoolean(single(test())) ? yes() : no ? no() : false],
        IFS: [2, Infinity, (...args) => {
            for (let i = 0; i + 1 < args.length; i += 2) if (toBoolean(single(args[i]()))) return args[i + 1]();
            return fail('#N/A');
        }],
        SWITCH: [3, Infinity, (value, ...rest) => {
            const wanted = single(value());
            let i = 0;
            for (; i + 1 < rest.length; i += 2) if (compare(wanted, single(rest[i]())) === 0) return rest[i + 1]();
            return i < rest.length ? rest[i]() : fail('#N/A');
        }]
    };

    // -------- WORKING OUT THE VALUE --------
    // Each parse step returns a function that gives the value, so unused IF branches are never run
    function parse(tokens, sheet) {
        let index = 0;
        const isOp = (...values) => tokens[index]?.type === 'op' && values.includes(tokens[index].value);
        const take = (value) => isOp(value) ? tokens[index++] : fail('#ERROR');

        const readCell = (row, col) => row >= 0 && row < sheet.rows && col >= 0 && col < sheet.cols
            ? cellValue(sheet.getValue(row, col))
            : fail('#REF!');

        function binary(next, operators, calculate) {
            let left = next();
            while (isOp(...operators)) {
                const operator = tokens[index++].value;
                const a = left;
                const b = next();
                left = () => calculate(operator, single(a()), single(b()));
            }
            return left;
        }

        const comparison = () => binary(joining, Object.keys(COMPARISONS), (op, a, b) => COMPARISONS[op](compare(a, b)));
        const joining = () => binary(adding, ['&'], (op, a, b) => toText(a) + toText(b));
        const adding = () => binary(multiplying, ['+', '-'],
            (op, a, b) => op === '+' ? toNumber(a) + toNumber(b) : toNumber(a) - toNumber(b));
        const multiplying = () => binary(powers, ['*', '/'], (op, a, b) => {
            if (op === '*') return toNumber(a) * toNumber(b);
            return toNumber(b) === 0 ? fail('#DIV/0!') : toNumber(a) / toNumber(b);
        });
        const powers = () => binary(signed, ['^'], (op, a, b) => toNumber(a) ** toNumber(b));

        function signed() {
            if (isOp('-')) {
                index++;
                const value = signed();
                return () => -toNumber(single(value()));
            }
            if (isOp('+')) {
                index++;
                return signed();
            }
            let value = operand();
            while (isOp('%')) {
                index++;
                const whole = value;
                value = () => toNumber(single(whole())) / 100;
            }
            return value;
        }

        function operand() {
            const token = tokens[index++];
            if (!token) return fail('#ERROR');
            if (token.type === 'text') return () => token.value;
            if (token.type === 'number') return () => Number(token.value);
            if (token.type === 'ref') return reference(token);
            if (token.type === 'error') return () => fail(token.value);
            if (token.type === 'name') return isOp('(') ? call(token.value.toUpperCase()) : constant(token.value);
            if (token.value !== '(') return fail('#ERROR');
            const value = comparison();
            take(')');
            return value;
        }

        function constant(name) {
            if (/^(true|false)$/i.test(name)) return () => name.toLowerCase() === 'true';
            return () => fail('#NAME?');
        }

        function reference(from) {
            if (!isOp(':')) return () => readCell(from.row, from.col);
            index++;
            const to = tokens[index++];
            if (to?.type !== 'ref') return fail('#ERROR');
            const span = (a, b) => Array.from({ length: Math.abs(a - b) + 1 }, (_, offset) => Math.min(a, b) + offset);
            return () => {
                // Check the corners first, so a huge range is refused instead of built
                readCell(from.row, from.col);
                readCell(to.row, to.col);
                return { range: span(from.row, to.row).map(row => span(from.col, to.col).map(col => readCell(row, col))) };
            };
        }

        function call(name) {
            take('(');
            const args = [];
            if (!isOp(')')) {
                do args.push(comparison()); while (isOp(',') && ++index);
            }
            take(')');
            const lazy = Object.hasOwn(LAZY_FUNCTIONS, name);
            if (!lazy && !Object.hasOwn(FUNCTIONS, name)) return () => fail('#NAME?');
            const [fewest, most, run] = lazy ? LAZY_FUNCTIONS[name] : FUNCTIONS[name];
            if (args.length < fewest || args.length > most) return fail('#ERROR');
            return () => run(...(lazy ? args : args.map(arg => arg())));
        }

        const result = comparison();
        if (index < tokens.length) fail('#ERROR');
        return result;
    }

    function evaluate(source, sheet) {
        if (source.trim() === '') return '';
        try {
            const tokens = tokenize(source);
            const value = single(parse(tokens, sheet)());
            if (typeof value === 'boolean') return toText(value);
            // A plain reference to a blank cell shows 0, as in Excel
            if (typeof value !== 'number') return value === '' && tokens.length === 1 && tokens[0].type === 'ref' ? 0 : value;
            return Number.isFinite(value) ? tidy(value) : fail('#NUM!');
        } catch (error) {
            return error instanceof FormulaError ? error.code : '#ERROR';
        }
    }

    function columnLetters(col) {
        return (col >= 26 ? columnLetters(Math.floor(col / 26) - 1) : '') + String.fromCharCode(65 + col % 26);
    }

    function shift(formula, rows, cols) {
        // Text in quotes is matched first, so "A1" inside it is left alone
        return formula.replace(/"(?:[^"]|"")*"|(?<![A-Z0-9_$.])(\$?)([A-Z]{1,3})(\$?)(\d+)(?![A-Z0-9_(])/gi,
            (match, fixedCol, letters, fixedRow, digits) => {
                if (letters === undefined) return match;
                const col = columnIndex(letters) + (fixedCol ? 0 : cols);
                const row = Number(digits) + (fixedRow ? 0 : rows);
                return col < 0 || row < 1 ? '#REF!' : fixedCol + columnLetters(col) + fixedRow + row;
            });
    }

    return { evaluate, shift };
})();
