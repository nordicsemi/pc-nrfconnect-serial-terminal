/*
 * Copyright (c) 2026 Nordic Semiconductor ASA
 *
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */

import React from 'react';
import { Provider, useSelector } from 'react-redux';
import {
    createSerialPort,
    logger,
} from '@nordicsemiconductor/pc-nrfconnect-shared';
import { configureStore } from '@reduxjs/toolkit';
import {
    act,
    fireEvent,
    render,
    renderHook,
    screen,
    waitFor,
} from '@testing-library/react';
import { ipcRenderer, type IpcRendererEvent } from 'electron';
import fs, {
    mkdtempSync,
    readFileSync,
    rmSync,
    statSync,
    writeFileSync,
    WriteStream,
} from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

import { setRemoveEscapeCodes as persistRemoveEscapeCodes } from '../../app/store';
import appReducer from '../../appReducer';
import ContinuousLog from '../../components/Terminal/TerminalSettings/ContinuousLog';
import useContinuousLog from '../../hooks/useContinuousLog';
import selectLogFile from '../../utils/selectLogFile';
import {
    getContinuousLogFilePath,
    getSerialPort,
    setEchoOnShell,
    setLineMode,
    setRemoveEscapeCodes,
    setSerialPort,
} from '../terminal/terminalSlice';
import {
    getContinuousLogSize,
    MAX_PENDING_BYTES,
    startContinuousLog,
    stopContinuousLog,
} from './effects';

jest.mock('../../app/store', () => ({
    getScrollback: () => 1000,
    getRemoveEscapeCodes: () => true,
    setRemoveEscapeCodes: jest.fn(),
    getPathToHistoryFile: () => '',
    getMaxNumberOfLinesInHistoryFile: () => 1000,
}));

jest.mock('../../utils/selectLogFile');

const SLEEP_BLOCKER_ID = 42;

const createStore = () =>
    configureStore({
        reducer: { app: appReducer },
        middleware: getDefaultMiddleware =>
            getDefaultMiddleware({
                serializableCheck: false,
                immutableCheck: false,
            }),
    });

// The launcher sends to all listeners that were ever registered for a port
const broadcast = (channel: string, data: unknown, path = 'COM1') =>
    jest
        .mocked(ipcRenderer.on)
        .mock.calls.filter(([name]) => name === `${channel}_${path}`)
        .forEach(([, listener]) => listener({} as IpcRendererEvent, data));
const receive = (data: string | Buffer, path?: string) =>
    broadcast('serialport:on-data', Buffer.from(data as string), path);
const send = (data: string | Uint8Array | number[]) =>
    broadcast('serialport:on-write', data);

describe('continuous log', () => {
    let directory: string;
    let filePath: string;
    let store: ReturnType<typeof createStore>;

    const renderAndConnect = async () => {
        renderHook(() => useContinuousLog(useSelector(getSerialPort)), {
            wrapper: ({ children }) => (
                <Provider store={store}>{children}</Provider>
            ),
        });
        await connect();
    };
    const connect = async (path = 'COM1') => {
        const port = await createSerialPort({ path, baudRate: 115200 });
        act(() => {
            store.dispatch(setSerialPort(port));
        });
    };
    const disconnect = () =>
        act(() => {
            store.dispatch(setSerialPort(undefined));
        });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const dispatch = (action: any) => act(() => store.dispatch(action));

    const activeFilePath = () =>
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        getContinuousLogFilePath(store.getState() as any);
    const expectLog = (expected: string) =>
        waitFor(() => expect(readFileSync(filePath, 'latin1')).toBe(expected));

    const expectToBeClosed = (write: jest.SpyInstance) =>
        waitFor(() => expect(write.mock.contexts[0].closed).toBe(true));

    beforeEach(() => {
        jest.clearAllMocks();
        jest.mocked(ipcRenderer.invoke).mockImplementation(channel =>
            Promise.resolve(
                channel === 'prevent-sleep:start'
                    ? SLEEP_BLOCKER_ID
                    : undefined,
            ),
        );
        jest.spyOn(logger, 'error');

        directory = mkdtempSync(join(tmpdir(), 'continuous-log-'));
        filePath = join(directory, 'log.txt');

        store = createStore();
    });

    afterEach(() => {
        jest.restoreAllMocks();
        dispatch(stopContinuousLog());
        rmSync(directory, { recursive: true, force: true, maxRetries: 5 });
    });

    test('writes received data unchanged except for escape codes', async () => {
        await renderAndConnect();
        const data = Buffer.from([0, 0x08, 0x9b, 0xff, 0xc3]);

        dispatch(startContinuousLog(filePath));
        receive(data);
        receive('\r\n\r\n  [1;31m] indented');

        await expectLog(`${data.toString('latin1')}\r\n\r\n  [1;31m] indented`);
    });

    const WITH_ESCAPE_CODES =
        '\x1b[1;31m<err>\x1b[0m failed\r\n' + // Colors
        'uart:~$ \x1b[8D\x1b[J\x1b[?7hls\r\n' + // Cursor
        '\x1b]0;title\x07a\x1b]0;title\x1b\\b\r\n' + // Window title
        '\x1bP+q6E\x1b\\d\r\n' + // Query
        '\x1bc\x1b(Bc\x1b7\r\n' + // Short codes
        '\x1b]not terminated\r\n';
    const WITHOUT_ESCAPE_CODES =
        '<err> failed\r\nuart:~$ ls\r\nab\r\nd\r\nc\r\n\x1b]not terminated\r\n';

    test('removes escape codes', async () => {
        await renderAndConnect();
        dispatch(startContinuousLog(filePath));
        receive(WITH_ESCAPE_CODES);

        await expectLog(WITHOUT_ESCAPE_CODES);
    });

    test('removes escape codes that arrive in several parts', async () => {
        await renderAndConnect();
        dispatch(startContinuousLog(filePath));
        [...WITH_ESCAPE_CODES].forEach(character => receive(character));

        await expectLog(WITHOUT_ESCAPE_CODES);
    });

    test('keeps the text after an escape code that was cut off', async () => {
        await renderAndConnect();
        dispatch(startContinuousLog(filePath));
        receive('\x1b[1;3\x1b[0m');
        receive('*** Booting\r\n');

        await expectLog('\x1b[1;3*** Booting\r\n');
    });

    test('keeps escape codes if they shall not be removed', async () => {
        await renderAndConnect();
        dispatch(setRemoveEscapeCodes(false));
        dispatch(startContinuousLog(filePath));
        [...WITH_ESCAPE_CODES].forEach(character => receive(character));
        disconnect();
        await connect();
        receive(Buffer.from([0, 0x1b, 0x9b, 0xff, 0xc3, 0x1b]));

        await expectLog(`${WITH_ESCAPE_CODES}\0\x1b\x9b\xff\xc3\x1b`);
    });

    test('only contains data between start and stop', async () => {
        await renderAndConnect();
        const write = jest.spyOn(WriteStream.prototype, 'write');
        writeFileSync(filePath, 'Old content that is longer');

        receive('before ');
        dispatch(startContinuousLog(filePath));
        receive('during');
        await waitFor(() => expect(getContinuousLogSize()).toBe(6));
        dispatch(stopContinuousLog());
        receive(' after');

        await expectLog('during');
        expect(activeFilePath()).toBeUndefined();
        await expectToBeClosed(write);
    });

    test('marks sent commands in line mode', async () => {
        await renderAndConnect();
        dispatch(startContinuousLog(filePath));
        send('AT\r\n');
        receive('OK\r\n');

        await expectLog('> AT\r\nOK\r\n');
    });

    test('handles all types of sent data', async () => {
        await renderAndConnect();
        dispatch(startContinuousLog(filePath));
        send('\f');
        send(new Uint8Array([0x41, 0x54]));
        send([0x41, 0x54]);

        await expectLog('> AT\r\n> AT\r\n');
    });

    test('does not write sent data twice if the device echoes it', async () => {
        await renderAndConnect();
        dispatch(startContinuousLog(filePath));
        dispatch(setLineMode(false));
        send('a');
        receive('a');

        await expectLog('a');
    });

    test('writes sent data in shell mode if the device does not echo it', async () => {
        await renderAndConnect();
        dispatch(startContinuousLog(filePath));
        dispatch(setLineMode(false));
        dispatch(setEchoOnShell(false));
        send('a');
        send('\r');
        receive('\r\nb');

        await expectLog('a\r\nb');
    });

    test('continues in the same file after a reconnect', async () => {
        await renderAndConnect();
        dispatch(startContinuousLog(filePath));
        receive('first \x1b[0');
        disconnect();
        await connect();
        receive('[second] ');
        disconnect();
        await connect('COM2');
        receive('third', 'COM2');

        await expectLog('first [second] third');
        expect(activeFilePath()).toBe(filePath);
    });

    test('stops on errors and can be started again', async () => {
        await renderAndConnect();
        dispatch(startContinuousLog(join(directory, 'missing', 'log.txt')));

        await waitFor(() => expect(activeFilePath()).toBeUndefined());
        expect(logger.error).toHaveBeenCalledWith(
            expect.stringContaining('ENOENT'),
        );

        dispatch(startContinuousLog(filePath));
        receive('works');

        await expectLog('works');
    });

    test('is not affected by errors of an earlier log', async () => {
        await renderAndConnect();
        dispatch(startContinuousLog(join(directory, 'missing', 'log.txt')));
        dispatch(startContinuousLog(filePath));

        await waitFor(() => expect(logger.error).toHaveBeenCalledTimes(1));
        expect(activeFilePath()).toBe(filePath);
        await waitFor(() =>
            expect(ipcRenderer.send).toHaveBeenCalledWith(
                'prevent-sleep:end',
                SLEEP_BLOCKER_ID,
            ),
        );
        receive('works');
        await expectLog('works');
    });

    test('stops if writing fails', async () => {
        await renderAndConnect();
        dispatch(startContinuousLog(filePath));
        receive('written');
        await expectLog('written');

        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const failToWrite: any = (...args: any[]) =>
            args.at(-1)(new Error('ENOSPC'), 0);
        jest.spyOn(fs, 'write').mockImplementation(failToWrite);
        jest.spyOn(fs, 'writev').mockImplementation(failToWrite);
        receive('lost');

        await waitFor(() => expect(activeFilePath()).toBeUndefined());
        expect(logger.error).toHaveBeenCalledWith(
            expect.stringContaining('ENOSPC'),
        );
        await expectLog('written');
    });

    test.each([true, false])(
        'does not keep the large buffers of small chunks in memory (removing escape codes: %s)',
        async withoutEscapeCodes => {
            await renderAndConnect();
            dispatch(setRemoveEscapeCodes(withoutEscapeCodes));
            const write = jest.spyOn(WriteStream.prototype, 'write');
            dispatch(startContinuousLog(filePath));
            const largeBuffer = Buffer.alloc(64 * 1024, 'a');
            broadcast('serialport:on-data', largeBuffer.subarray(0, 4));

            const written = write.mock.calls[0][0] as Uint8Array;
            expect(written.buffer).not.toBe(largeBuffer.buffer);
            await expectLog('aaaa');
        },
    );

    test('stops if too much data is waiting to be written', async () => {
        await renderAndConnect();
        const write = jest.spyOn(WriteStream.prototype, 'write');
        dispatch(startContinuousLog(filePath));
        act(() => receive(Buffer.alloc(MAX_PENDING_BYTES + 1)));

        expect(activeFilePath()).toBeUndefined();
        expect(logger.error).toHaveBeenCalledTimes(1);
        await expectToBeClosed(write);
        expect(statSync(filePath).size).toBe(0);
    });

    test('lets the computer sleep again when the window is closed', async () => {
        await renderAndConnect();
        dispatch(startContinuousLog(filePath));
        expect(ipcRenderer.invoke).toHaveBeenCalledWith('prevent-sleep:start');

        act(() => {
            window.dispatchEvent(new Event('pagehide'));
        });

        await waitFor(() =>
            expect(ipcRenderer.send).toHaveBeenCalledWith(
                'prevent-sleep:end',
                SLEEP_BLOCKER_ID,
            ),
        );
        expect(activeFilePath()).toBeUndefined();
    });

    test('can be started and stopped with the button', async () => {
        render(<ContinuousLog />, {
            wrapper: ({ children }) => (
                <Provider store={store}>{children}</Provider>
            ),
        });

        const toggle = screen.getByLabelText('Remove ANSI escape codes');
        expect(toggle).toBeChecked();
        fireEvent.click(toggle);
        expect(toggle).not.toBeChecked();
        expect(persistRemoveEscapeCodes).toHaveBeenCalledWith(false);

        jest.mocked(selectLogFile).mockResolvedValueOnce(undefined);
        fireEvent.click(screen.getByText('Start continuous logging'));
        await waitFor(() => expect(selectLogFile).toHaveBeenCalledTimes(1));
        expect(activeFilePath()).toBeUndefined();

        jest.mocked(selectLogFile).mockResolvedValueOnce(filePath);
        fireEvent.click(screen.getByText('Start continuous logging'));
        expect(await screen.findByText('log.txt')).toBeInTheDocument();
        expect(
            await screen.findByText(/^Estimated space limit/),
        ).toBeInTheDocument();
        expect(activeFilePath()).toBe(filePath);
        expect(toggle).toBeDisabled();

        fireEvent.click(screen.getByText('Stop continuous logging'));
        expect(activeFilePath()).toBeUndefined();
        expect(screen.queryByText('log.txt')).not.toBeInTheDocument();
        expect(
            screen.queryByText(/^Estimated space limit/),
        ).not.toBeInTheDocument();
        expect(toggle).toBeEnabled();
    });
});
