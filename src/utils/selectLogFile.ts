/*
 * Copyright (c) 2026 Nordic Semiconductor ASA
 *
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */

import { dialog, getCurrentWindow } from '@electron/remote';
import { logger } from '@nordicsemiconductor/pc-nrfconnect-shared';

export default async () => {
    const browserWindow = getCurrentWindow();

    const date = new Date(Date.now());
    const formattedDate = `${date.getDate().toString().padStart(2, '0')}${(
        date.getMonth() + 1
    )
        .toString()
        .padStart(2, '0')}${date.getFullYear()}_${date
        .getHours()
        .toString()
        .padStart(2, '0')}${date
        .getMinutes()
        .toString()
        .padStart(2, '0')}${date.getSeconds().toString().padStart(2, '0')}`;
    const fileName = `serial-terminal-${formattedDate}.txt`;
    const { filePath, canceled } = await dialog.showSaveDialog(browserWindow, {
        title: 'Save Serial Terminal logs',
        defaultPath: fileName,
        properties: ['createDirectory', 'showOverwriteConfirmation'],
    });

    if (canceled || filePath == null) {
        logger.debug('Saving cancelled while selecting the log file location.');
        return;
    }

    return filePath;
};
