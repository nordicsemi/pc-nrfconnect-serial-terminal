/*
 * Copyright (c) 2026 Nordic Semiconductor ASA
 *
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */

import React from 'react';
import { useDispatch, useSelector } from 'react-redux';
import {
    FileLink,
    StartStopButton,
    Toggle,
} from '@nordicsemiconductor/pc-nrfconnect-shared';
import { basename } from 'path';

import {
    startContinuousLog,
    stopContinuousLog,
} from '../../../features/continuousLog/effects';
import {
    getContinuousLogFilePath,
    getRemoveEscapeCodes,
    setRemoveEscapeCodes,
} from '../../../features/terminal/terminalSlice';
import selectLogFile from '../../../utils/selectLogFile';
import StorageEstimate from './StorageEstimate';

export default () => {
    const dispatch = useDispatch();
    const activeFilePath = useSelector(getContinuousLogFilePath);
    const withoutEscapeCodes = useSelector(getRemoveEscapeCodes);

    const start = async () => {
        const filePath = await selectLogFile();
        if (filePath) dispatch(startContinuousLog(filePath));
    };

    return (
        <>
            <StartStopButton
                title="Write all sent and received data to a file until you stop it, also when the device reconnects."
                startText="Start continuous logging"
                stopText="Stop continuous logging"
                started={activeFilePath != null}
                onClick={() =>
                    activeFilePath ? dispatch(stopContinuousLog()) : start()
                }
                large={false}
            />
            {activeFilePath && (
                <>
                    <div
                        title={activeFilePath}
                        className="tw-flex tw-justify-center tw-text-xs"
                    >
                        <FileLink
                            label={basename(activeFilePath)}
                            fileLocation={activeFilePath}
                        />
                    </div>
                    <StorageEstimate filePath={activeFilePath} />
                </>
            )}
            <Toggle
                title="Toggle this option on to remove ANSI escape codes, for example for colors, from the continuous log. Toggle this option off to write the received data exactly as the device sends it. This cannot be changed while logging."
                isToggled={withoutEscapeCodes}
                onToggle={value => dispatch(setRemoveEscapeCodes(value))}
                label="Remove ANSI escape codes"
                disabled={activeFilePath != null}
            />
        </>
    );
};
