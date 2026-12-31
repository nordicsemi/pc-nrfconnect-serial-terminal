/*
 * Copyright (c) 2026 Nordic Semiconductor ASA
 *
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */

import { useEffect } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { type SerialPort } from '@nordicsemiconductor/pc-nrfconnect-shared';

import { writeToContinuousLog } from '../features/continuousLog/effects';
import {
    getContinuousLogFilePath,
    getEchoOnShell,
    getLineMode,
    getRemoveEscapeCodes,
} from '../features/terminal/terminalSlice';
import removeEscapeCodes from '../utils/removeEscapeCodes';

// Sent data is logged in the same cases in which the terminal displays it. In
// Shell mode, if the device echoes it, it is already part of the received data.
const formatSentData = (
    data: Uint8Array,
    lineMode: boolean,
    echoOnShell: boolean,
) => {
    // At runtime this can also be a string or an array of numbers
    const text = Buffer.from(data).toString();

    if (lineMode) return text === '\f' ? '' : `> ${text.trim()}\r\n`;

    return !echoOnShell && /^[ -~]/.test(text) ? text : '';
};

export default (serialPort?: SerialPort) => {
    const dispatch = useDispatch();
    const isLogging = useSelector(getContinuousLogFilePath) != null;
    const lineMode = useSelector(getLineMode);
    const echoOnShell = useSelector(getEchoOnShell);
    const withoutEscapeCodes = useSelector(getRemoveEscapeCodes);

    useEffect(() => {
        if (!isLogging) return;

        // Both also copy the data, which is important because it is just a small
        // part of a 64 KB buffer. That would otherwise stay in memory until the
        // data is written.
        const convert = withoutEscapeCodes
            ? removeEscapeCodes()
            : (data: Uint8Array) => Buffer.from(data);
        return serialPort?.onData(data =>
            dispatch(writeToContinuousLog(convert(data))),
        );
    }, [dispatch, isLogging, serialPort, withoutEscapeCodes]);

    useEffect(() => {
        if (!isLogging) return;

        return serialPort?.onDataWritten(data => {
            const sentData = formatSentData(data, lineMode, echoOnShell);
            if (sentData) dispatch(writeToContinuousLog(sentData));
        });
    }, [dispatch, echoOnShell, isLogging, lineMode, serialPort]);
};
