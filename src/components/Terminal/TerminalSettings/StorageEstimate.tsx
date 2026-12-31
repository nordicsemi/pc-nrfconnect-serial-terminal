/*
 * Copyright (c) 2026 Nordic Semiconductor ASA
 *
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */

import React, { useEffect, useState } from 'react';
import { statfs } from 'fs/promises';
import { dirname } from 'path';

import { getContinuousLogSize } from '../../../features/continuousLog/effects';

const UPDATE_INTERVAL = 5000;
// Devices often send data in bursts, so use the average of the last 10 minutes
const MAX_SAMPLES = (10 * 60 * 1000) / UPDATE_INTERVAL + 1;

const HOUR = 60 * 60 * 1000;

const formatSize = (bytes: number) => {
    const units = ['B', 'kB', 'MB', 'GB', 'TB'];
    let size = bytes;
    while (size >= 1000 && units.length > 1) {
        size /= 1000;
        units.shift();
    }
    return `${size.toFixed(1)} ${units[0]}`;
};

const formatHours = (hours: number) => {
    if (hours > 365 * 24) return 'more than 1 year';

    const days = Math.floor(hours / 24);
    const minutes = Math.floor((hours * 60) % 60);
    return `~${days > 0 ? `${days}d ` : ''}${Math.floor(hours % 24)}:${minutes
        .toString()
        .padStart(2, '0')}h`;
};

export default ({ filePath }: { filePath: string }) => {
    const [estimate, setEstimate] = useState<string>();

    useEffect(() => {
        const samples: { time: number; size: number }[] = [];
        let timeoutId: NodeJS.Timeout;
        let isActive = true;

        const update = async () => {
            const freeSpace = await statfs(dirname(filePath)).then(
                ({ bavail, bsize }) => bavail * bsize,
                () => undefined,
            );
            if (!isActive) return;

            samples.push({
                time: performance.now(),
                size: getContinuousLogSize(),
            });
            if (samples.length > MAX_SAMPLES) samples.shift();

            const first = samples[0];
            const last = samples[samples.length - 1];
            const sizePerHour =
                ((last.size - first.size) / (last.time - first.time)) * HOUR;

            if (freeSpace == null) {
                setEstimate(undefined);
            } else {
                const limit =
                    samples.length > 1
                        ? `${formatHours(freeSpace / Math.max(sizePerHour, 1))} at ${formatSize(sizePerHour)}/h`
                        : 'is being calculated';
                setEstimate(
                    `Estimated space limit ${limit}. Available disk space ${formatSize(freeSpace)}`,
                );
            }

            timeoutId = setTimeout(update, UPDATE_INTERVAL);
        };
        update();

        return () => {
            isActive = false;
            clearTimeout(timeoutId);
        };
    }, [filePath]);

    if (!estimate) return null;

    return (
        <div className="tw-border tw-border-solid tw-border-gray-200 tw-p-2 tw-text-[10px] tw-text-gray-400">
            {estimate}
        </div>
    );
};
