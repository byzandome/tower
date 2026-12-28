#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/5d5ed774fb3c5c08146bc5328952069b9c6ecee02eb9b220d909851f25249c68/contract';
import endContract from '../../snapshots/5d5ed774fb3c5c08146bc5328952069b9c6ecee02eb9b220d909851f25249c68/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/9ea16ffa78960988bd989ff0a26af47f7d352da57fb8b948f2d5b2aa9db5b81f/contract';
import startContract from '../../snapshots/9ea16ffa78960988bd989ff0a26af47f7d352da57fb8b948f2d5b2aa9db5b81f/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, lit } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addColumn({
        schema: 'public',
        table: 'audit_records',
        column: col('private', 'bool', {
          notNull: true,
          default: lit(false),
          codecRef: { codecId: 'pg/bool@1' },
        }),
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
