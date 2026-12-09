import { parseLua } from './parser.js';
import { printAst } from './printer.js';
import { controlFlowFlattener } from './flattener.js';
import { modulizer } from './modulizer.js';
import { controlFlowRewriter } from './control-flow.js';
import { opaquePredicateRewriter } from './opaque.js';
import { identifierRewriter, doStatementRewriter } from './rewriters.js';


/** Apply the Free-version AST post-processing pipeline in C# order. */
export function postProcessAst(source, { random, serialized, entryPoint }) {
  let ast = parseLua(source);
  ast.statements.unshift({ type: 'LocalDecl', names: ['_IB_CONDITION_RESULT_'], values: [{ type: 'Literal', kind: 'nil', text: 'nil' }] });
  controlFlowFlattener(ast, random);
  ast = parseLua(modulizer(ast, random));
  for (let i = 0, count = random.range(1, 3); i < count; i++) {
    controlFlowRewriter(ast, random);
    ast = parseLua(printAst(ast));
  }
  ast = opaquePredicateRewriter(ast, random);
  ast = parseLua(printAst(ast));
  ast = identifierRewriter(ast, random, serialized, entryPoint);
  doStatementRewriter(ast, random);
  return printAst(ast);
}
