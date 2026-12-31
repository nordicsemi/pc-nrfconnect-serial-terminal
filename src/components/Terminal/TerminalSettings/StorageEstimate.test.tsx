/*
 * Copyright (c) 2026 Nordic Semiconductor ASA
 *
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */

import React from 'react';
import { act, render } from '@testing-library/react';
import { type StatsFs } from 'fs';
import { statfs } from 'fs/promises';
import { join } from 'path';

import { getContinuousLogSize } from '../../../features/continuousLog/effects';
import StorageEstimate from './StorageEstimate';

jest.mock('fs/promises', () => ({ statfs: jest.fn() }));
jest.mock('../../../features/continuousLog/effects', () => ({
    getContinuousLogSize: jest.fn(),
}));

const GB = 1e9;
const SECOND = 1000;
const MINUTE = 60 * SECOND;

describe('storage estimate', () => {
    let container: HTMLElement;
    let unmount: () => void;

    const wait = (time: number) =>
        act(() => jest.advanceTimersByTimeAsync(time));
    const renderEstimate = async () => {
        ({ container, unmount } = render(
            <StorageEstimate filePath={join('folder', 'log.txt')} />,
        ));
        await wait(0);
    };
    const setFreeSpace = (bytes: number) =>
        jest.mocked(statfs).mockResolvedValue({
            bavail: bytes / 1000,
            bsize: 1000,
        } as StatsFs);
    const setLogSize = (bytes: number) =>
        jest.mocked(getContinuousLogSize).mockReturnValue(bytes);

    beforeEach(() => {
        jest.useFakeTimers();
        jest.clearAllMocks();
        setFreeSpace(100 * GB);
        setLogSize(0);
    });

    afterEach(() => {
        jest.useRealTimers();
    });

    test('is updated while logging', async () => {
        await renderEstimate();
        expect(statfs).toHaveBeenCalledWith('folder');
        expect(container).toHaveTextContent(
            'Estimated space limit is being calculated. Available disk space 100.0 GB',
        );

        setLogSize(3e6);
        await wait(5 * SECOND);
        expect(container).toHaveTextContent(
            'Estimated space limit ~1d 22:17h at 2.2 GB/h. Available disk space 100.0 GB',
        );

        setLogSize(6e6);
        setFreeSpace(10 * GB);
        await wait(5 * SECOND);
        expect(container).toHaveTextContent(
            'Estimated space limit ~4:37h at 2.2 GB/h. Available disk space 10.0 GB',
        );
    });

    test('uses the average of the last 10 minutes', async () => {
        await renderEstimate();
        setLogSize(2 * GB);
        await wait(5 * MINUTE);
        expect(container).toHaveTextContent('at 24.0 GB/h');
        await wait(5 * MINUTE);
        expect(container).toHaveTextContent('at 12.0 GB/h');
        await wait(5 * SECOND);
        expect(container).toHaveTextContent('more than 1 year at 0.0 B/h');

        setFreeSpace(0);
        await wait(5 * SECOND);
        expect(container).toHaveTextContent('~0:00h at 0.0 B/h');
    });

    test('checks the disk only every 5 seconds and until logging stops', async () => {
        await renderEstimate();
        await wait(MINUTE);
        expect(statfs).toHaveBeenCalledTimes(13);

        unmount();
        await wait(MINUTE);
        expect(statfs).toHaveBeenCalledTimes(13);
    });

    test('does not continue if logging stops while checking the disk', async () => {
        let finishCheck = (_: StatsFs) => {};
        jest.mocked(statfs).mockReturnValue(
            new Promise(resolve => {
                finishCheck = resolve;
            }),
        );
        await renderEstimate();
        unmount();
        finishCheck({ bavail: 1, bsize: 1 } as StatsFs);
        await wait(MINUTE);
        expect(statfs).toHaveBeenCalledTimes(1);
    });

    test('is hidden while the free space is unknown', async () => {
        jest.mocked(statfs).mockRejectedValue(new Error('ENOENT'));
        await renderEstimate();
        expect(container).toBeEmptyDOMElement();

        setFreeSpace(GB);
        await wait(5 * SECOND);
        expect(container).toHaveTextContent('Available disk space 1.0 GB');
    });
});
