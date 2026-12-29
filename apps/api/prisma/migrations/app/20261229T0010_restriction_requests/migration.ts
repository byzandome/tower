#!/usr/bin/env -S bun
import type { Contract as Start } from '../../snapshots/5d5ed774fb3c5c08146bc5328952069b9c6ecee02eb9b220d909851f25249c68/contract';
import startContract from '../../snapshots/5d5ed774fb3c5c08146bc5328952069b9c6ecee02eb9b220d909851f25249c68/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/78fca20ae3c086d092dbae3741167aff11b21040d4d6e37bf4e9569f38f98204/contract';
import endContract from '../../snapshots/78fca20ae3c086d092dbae3741167aff11b21040d4d6e37bf4e9569f38f98204/contract.json' with { type: 'json' };
import { Migration, MigrationCLI } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addNativeEnumValue({
        schema: 'public',
        typeName: 'data_subject_request_type',
        value: 'restriction',
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
