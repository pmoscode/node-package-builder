import { Worker } from '../../lib/worker';
import os from 'os';
import path from 'path';

function createWorker(): Worker {
    const originalArgv = process.argv;
    const cwdSpy = jest.spyOn(process, 'cwd').mockReturnValue(path.join(os.tmpdir(), 'npb-worker-test-root'));
    process.argv = originalArgv.slice(0, 2);

    try {
        return new Worker();
    } finally {
        process.argv = originalArgv;
        cwdSpy.mockRestore();
    }
}

describe('Testing Worker class', () => {
    test('getPackageJson loads the current package and creates a backup when no backup exists', () => {
        const worker = createWorker();
        const workerUtil = (worker as any).utils;
        const hasBackup = jest.spyOn(workerUtil, 'isBackupExisting').mockReturnValue(false);
        const loadPackage = jest.spyOn(workerUtil, 'loadPackageJson').mockReturnValue('{"name":"app"}');
        const dryRun = jest.spyOn(workerUtil, 'isDryRun').mockReturnValue(false);
        const backup = jest.spyOn(workerUtil, 'backupPackageJson').mockImplementation(() => undefined);

        const result = (worker as any).getPackageJson();

        expect(result).toStrictEqual({ name: 'app' });
        expect(hasBackup).toHaveBeenCalled();
        expect(loadPackage).toHaveBeenCalled();
        expect(dryRun).toHaveBeenCalled();
        expect(backup).toHaveBeenCalled();
    });

    test('getPackageJson skips backup creation during dry-run', () => {
        const worker = createWorker();
        const workerUtil = (worker as any).utils;
        jest.spyOn(workerUtil, 'isBackupExisting').mockReturnValue(false);
        jest.spyOn(workerUtil, 'loadPackageJson').mockReturnValue('{"name":"app"}');
        jest.spyOn(workerUtil, 'isDryRun').mockReturnValue(true);
        const backup = jest.spyOn(workerUtil, 'backupPackageJson');

        expect((worker as any).getPackageJson()).toStrictEqual({ name: 'app' });
        expect(backup).not.toHaveBeenCalled();
    });

    test('getPackageJson should return proper content if backup exists', () => {
        const worker: Worker = createWorker();

        const workerUtil: any = (worker as any).utils;

        const spyOnIsBackupExisting = jest.spyOn(workerUtil, 'isBackupExisting').mockReturnValue(true);
        const spyOnLoadBackupJson = jest.spyOn(workerUtil, 'loadBackupJson').mockReturnValue('{"test": true}');
        const spyOnLoadPackageJson = jest.spyOn(workerUtil, 'loadPackageJson').mockReturnValue('{"test": false}');

        const workerAny = worker as any;
        const returnObj = workerAny.getPackageJson();

        expect(spyOnIsBackupExisting).toHaveBeenCalled();
        expect(spyOnLoadBackupJson).toHaveBeenCalled();
        expect(returnObj).toStrictEqual({ test: true });
        expect(spyOnLoadPackageJson).not.toHaveBeenCalled();
    });

    test('start restores a backup for the reset environment', () => {
        const worker = createWorker();
        const workerUtil = (worker as any).utils;
        jest.spyOn(workerUtil, 'isResetEnvironment').mockReturnValue(true);
        jest.spyOn(workerUtil, 'isDryRun').mockReturnValue(false);
        const restore = jest.spyOn(workerUtil, 'restoreBackup').mockImplementation(() => undefined);

        worker.start();

        expect(restore).toHaveBeenCalledTimes(1);
    });

    test('start does not restore a backup during reset dry-run', () => {
        const worker = createWorker();
        const workerUtil = (worker as any).utils;
        jest.spyOn(workerUtil, 'isResetEnvironment').mockReturnValue(true);
        jest.spyOn(workerUtil, 'isDryRun').mockReturnValue(true);
        const restore = jest.spyOn(workerUtil, 'restoreBackup');
        const warn = jest.spyOn((worker as any).logger, 'warn');

        worker.start();

        expect(restore).not.toHaveBeenCalled();
        expect(warn).toHaveBeenCalled();
    });

    test('writeNewPackage writes merged content outside dry-run', () => {
        const worker = createWorker();
        const workerUtil = (worker as any).utils;
        jest.spyOn(workerUtil, 'isDryRun').mockReturnValue(false);
        const save = jest.spyOn(workerUtil, 'savePackageJson').mockImplementation(() => undefined);
        const packageData = { name: 'app' };

        (worker as any).writeNewPackage(packageData);

        expect(save).toHaveBeenCalledWith(packageData);
    });

    test('writeNewPackage only logs output during dry-run', () => {
        const worker = createWorker();
        const workerUtil = (worker as any).utils;
        jest.spyOn(workerUtil, 'isDryRun').mockReturnValue(true);
        const save = jest.spyOn(workerUtil, 'savePackageJson');
        const info = jest.spyOn((worker as any).logger, 'info');

        (worker as any).writeNewPackage({ name: 'app' });

        expect(save).not.toHaveBeenCalled();
        expect(info).toHaveBeenCalledTimes(4);
    });

    test('mergeJson recursively merges objects and replaces arrays', () => {
        const worker = createWorker();
        const packageJson = {
            scripts: { build: 'old build', test: 'jest' },
            dependencies: ['old-package'],
        };
        const environmentJson = {
            scripts: { build: 'new build' },
            dependencies: ['new-package'],
        };

        const workerUtil = (worker as any).utils;
        jest.spyOn(workerUtil, 'isReplace').mockReturnValue(false);
        jest.spyOn(workerUtil, 'isIncludeEnvironment').mockReturnValue(false);

        const result = (worker as any).mergeJson(packageJson, environmentJson);

        expect(result).toStrictEqual({
            scripts: { build: 'new build', test: 'jest' },
            dependencies: ['old-package', 'new-package'],
        });
        expect(packageJson.scripts.build).toBe('old build');
        expect(packageJson.dependencies).toEqual(['old-package']);
    });

    test('mergeJson should return replaced content if replace flag is set in cli parameters', () => {
        const environmentJson = {
            test: 'one',
            go: 'two',
        };

        const packageJson = {
            fake: 'three',
            bye: 'four',
        };

        const worker: Worker = createWorker();

        const workerUtil: any = (worker as any).utils;

        const spyOnIsReplace = jest.spyOn(workerUtil, 'isReplace').mockReturnValue(true);

        const workerAny = worker as any;
        const returnObj = workerAny.mergeJson(packageJson, environmentJson);

        expect(spyOnIsReplace).toHaveBeenCalled();
        expect(returnObj).toStrictEqual(environmentJson);
    });

    test('include-environment sets the marker on replaced package content', () => {
        const worker = createWorker();
        const workerUtil = (worker as any).utils;
        jest.spyOn(workerUtil, 'isReplace').mockReturnValue(true);
        jest.spyOn(workerUtil, 'isIncludeEnvironment').mockReturnValue(true);
        jest.spyOn(workerUtil, 'getEnvironment').mockReturnValue('production');

        const result = (worker as any).mergeJson({ ignored: true }, { name: 'app' });

        expect(result).toStrictEqual({ name: 'app', npbEnv: ['production'] });
    });

    test('mergeJson should return content eytended by the environment name if "--include-environment" flag is set in cli parameters', () => {
        const environmentJson = {
            test: 'one',
        };

        const packageJson = {
            fake: 'three',
        };

        const result = {
            test: 'one',
            fake: 'three',
            npbEnv: ['testing'],
        };

        const worker: Worker = createWorker();

        const workerUtil: any = (worker as any).utils;

        const spyOnIsReplace = jest.spyOn(workerUtil, 'isIncludeEnvironment').mockReturnValue(true);
        const spyOngetEnvironment = jest.spyOn(workerUtil, 'getEnvironment').mockReturnValue('testing');

        const workerAny = worker as any;
        const returnObj = workerAny.mergeJson(packageJson, environmentJson);

        expect(spyOnIsReplace).toHaveBeenCalled();
        expect(spyOngetEnvironment).toHaveBeenCalled();
        expect(returnObj).toStrictEqual(result);
    });
});
