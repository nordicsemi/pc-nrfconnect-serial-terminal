/*
 * Copyright (c) 2026 Nordic Semiconductor ASA
 *
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */

/* eslint-disable no-control-regex */

// In this order: codes for colors and moving the cursor, codes with a text like
// the window title, and short codes like the one for resetting the terminal
const escapeCodes =
    /\x1b(?:\[[0-?]*[ -/]*[@-~]|[\]PX^_][^\x00-\x1f]*(?:\x07|\x1b\\)|[ -/]*[0-Z\\^-~])/g;
const incompleteEscapeCode =
    /\x1b(?:\[[0-?]*[ -/]*|[\]PX^_][^\x00-\x1f]*\x1b?|[ -/]*)$/;

// Returns a function to call with each chunk of received data. If a chunk ends
// in the middle of an ANSI escape code, that part is kept for the next call.
export default () => {
    let incomplete = '';

    return (data: Uint8Array) => {
        // With latin1 all other bytes stay unchanged, also if they are not text
        const text = incomplete + Buffer.from(data).toString('latin1');
        incomplete = text.match(incompleteEscapeCode)?.[0] ?? '';

        return Buffer.from(
            text
                .slice(0, text.length - incomplete.length)
                .replace(escapeCodes, ''),
            'latin1',
        );
    };
};
