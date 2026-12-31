/*
 * Copyright (c) 2023 Nordic Semiconductor ASA
 *
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */
import React from 'react';
import { useDispatch } from 'react-redux';
import { Button } from '@nordicsemiconductor/pc-nrfconnect-shared';

import { setWriteLogToFile } from '../../../features/terminal/terminalSlice';
import selectLogFile from '../../../utils/selectLogFile';

export default () => {
    const dispatch = useDispatch();

    const saveToFile = async () => {
        const filePath = await selectLogFile();
        if (filePath) dispatch(setWriteLogToFile({ filePath }));
    };

    return (
        <Button onClick={saveToFile} variant="secondary" className="tw-w-full">
            Save to file
        </Button>
    );
};
