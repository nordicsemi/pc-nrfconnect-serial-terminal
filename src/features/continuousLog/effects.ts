/*
 * Copyright (c) 2026 Nordic Semiconductor ASA
 *
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */

import {
    type AppThunk,
    describeError,
    logger,
    preventSleep,
} from '@nordicsemiconductor/pc-nrfconnect-shared';
import { createWriteStream, type WriteStream } from 'fs';

import { type RootState } from '../../appReducer';
import { setContinuousLogFilePath } from '../terminal/terminalSlice';

// Data waits in memory until it is written. If the disk stalls without
// reporting an error, stop before the waiting data takes up too much memory. If
// it consists of many small chunks, it needs a multiple of this size.
export const MAX_PENDING_BYTES = 16 * 1024 * 1024;

let activeLog: { stream: WriteStream; cleanUp: () => void } | undefined;

export const startContinuousLog =
    (filePath: string): AppThunk<RootState> =>
    dispatch => {
        dispatch(stopContinuousLog());

        const stop = () => dispatch(stopContinuousLog());

        const stream = createWriteStream(filePath);
        stream.on('error', error => {
            logger.error(
                `Could not write the continuous log to ${filePath}: ${describeError(error)}`,
            );
            // The error may also occur after this log was already stopped
            if (activeLog?.stream === stream) stop();
        });

        // Without stopping on pagehide, closing the window would leave the
        // computer kept awake until the launcher is also closed.
        const sleepBlockerId = preventSleep.start();
        window.addEventListener('pagehide', stop);

        activeLog = {
            stream,
            cleanUp: () => {
                window.removeEventListener('pagehide', stop);
                sleepBlockerId.then(preventSleep.end);
            },
        };
        dispatch(setContinuousLogFilePath(filePath));
        logger.info(`Started continuous logging to ${filePath}`);
    };

export const stopContinuousLog = (): AppThunk<RootState> => dispatch => {
    if (!activeLog) return;

    activeLog.stream.end();
    activeLog.cleanUp();
    activeLog = undefined;
    dispatch(setContinuousLogFilePath(undefined));
    logger.info('Stopped continuous logging');
};

export const getContinuousLogSize = () => activeLog?.stream.bytesWritten ?? 0;

export const writeToContinuousLog =
    (data: string | Uint8Array): AppThunk<RootState> =>
    dispatch => {
        if (!activeLog) return;

        const { stream } = activeLog;
        stream.write(data);

        if (stream.writableLength > MAX_PENDING_BYTES) {
            logger.error(
                `Could not write the continuous log to ${stream.path} fast enough. The most recent data is missing in the file.`,
            );
            stream.destroy();
            dispatch(stopContinuousLog());
        }
    };
