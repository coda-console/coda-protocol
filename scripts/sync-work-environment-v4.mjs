// Writes schemas/protocol/v1/work-environment-v4.json from client/common.schema.json. Run after editing any env4* definition there.
// The host compiles each schema of a protocol on its own, so each of coda/work-environment@4's holds a copy of the definitions it uses;
// client/ is distributed without the protocol definitions, so the one source of them is client/common.schema.json.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { format } from './sync-work-environment.mjs';

const common = new URL('../client/common.schema.json', import.meta.url), target = new URL('../schemas/protocol/v1/work-environment-v4.json', import.meta.url);
const refs = value => value === null || typeof value !== 'object' ? []
  : Object.entries(value).flatMap(([key, item]) => key === '$ref' ? [item.slice('#/$defs/'.length)] : refs(item));

export function definition({ $defs }) {
  // A schema on its own: what it says, and every definition it comes to use.
  const alone = schema => {
    const used = new Set(refs(schema));
    for (const name of used) refs($defs[name]).forEach(each => used.add(each));
    return { ...schema, $defs: Object.fromEntries([...used].sort().map(name => [name, $defs[name]])) };
  };
  const of = name => ({ $ref: `#/$defs/env4${name}` });
  const operation = (description, input, result, more = {}) => ({ description, ...more, input: alone({ type: 'object', ...of(input) }), result: alone({ type: 'object', ...result }) });
  const safe = { safe: true };
  return {
    name: 'coda/work-environment@4',
    title: '环境',
    description: '一台机器上的环境：一棵树，每层有自己的实例、开关、参数和说明。由宿主持有、计算和写入，只在本机；与 coda/work-environment@3 各是各的记录。',
    spec: alone(of('StoredSpec')),
    status: { type: 'object', additionalProperties: false, properties: {} },
    operations: {
      list: operation('列出这台机器的环境树。', 'ListInput', of('ListResult'), safe),
      contents: operation('读一层的详情和开场表单。机主得 env4Contents；访客只能调这一个操作，得 env4VisitorContents，持有机按调用者用对应的那一份校验回包。', 'ContentsInput', { oneOf: [of('Contents'), of('VisitorContents')] }, safe),
      act: operation('开关一层、一个实例或一项，或写一个参数字段。', 'ActInput', of('Changed')),
      write: operation('新建一层，或整层更新。没写的本层实例即移除；还被要求或正在用时拒绝 instance_in_use，什么也没做。', 'WriteInput', of('WriteResult')),
      remove: operation('删除一层，连同挂在里面的东西、密钥、定时、工作区、给访客的授权和没认领的邀请。机器根和跟随已登记目录的环境层不能单独删除（invalid_state）：目录环境走 coda/project@1 的移除目录，两者成对删除；自建的非根环境照旧单独删除。还有下层时拒绝 environment_in_use。', 'RemoveInput', of('RemoveResult')),
      reset: operation('把一条非根环境恢复成干净的默认层：清掉本层另外挂的插件和定时、开关覆写、参数声明与填值、图标、简介、说明和必需列表，保留上级、名称和下层环境，已登记目录对应的层还保留它默认的原目录挂载。机器根拒绝 invalid_state；下层要求或仍在用要清掉的实例时拒绝 instance_in_use，什么也没做。', 'ResetInput', of('WriteResult')),
      'write-secrets': operation('写或清除本层一个实例的密钥。请求不留账；成功后原样重发得 revision_conflict。', 'WriteSecretsInput', of('Changed'), { idempotent: true }),
      sources: operation('列出可以挂的候选，每行带草稿和设置的候选。不带 kinds 只列目录和仓；带 environmentId 与 kinds 按类别列，每行带 kind。', 'SourcesInput', of('SourcesResult'), safe),
    },
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) writeFileSync(target, format(definition(JSON.parse(readFileSync(common, 'utf8')))) + '\n');
