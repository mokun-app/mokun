/*
 * Tags query aligned with tree-sitter-javascript `queries/tags.scm`.
 * Field alternations like `name: [(property_identifier) (identifier)]` are
 * PatternStructure errors against the JS WASM grammar — use the field's
 * actual node type. Capture names stay `@name.definition.*` for getSymbolRange.
 */
export default `
(method_definition
  name: (property_identifier) @name.definition.method) @definition.method

[
  (class
    name: (_) @name.definition.class)
  (class_declaration
    name: (_) @name.definition.class)
] @definition.class

[
  (function_expression
    name: (identifier) @name.definition.function)
  (function_declaration
    name: (identifier) @name.definition.function)
  (generator_function
    name: (identifier) @name.definition.function)
  (generator_function_declaration
    name: (identifier) @name.definition.function)
] @definition.function

(lexical_declaration
  (variable_declarator
    name: (identifier) @name.definition.function
    value: [(arrow_function) (function_expression)])) @definition.function

(variable_declaration
  (variable_declarator
    name: (identifier) @name.definition.function
    value: [(arrow_function) (function_expression)])) @definition.function

(assignment_expression
  left: [
    (identifier) @name.definition.function
    (member_expression
      property: (property_identifier) @name.definition.function)
  ]
  right: [(arrow_function) (function_expression)]
) @definition.function

(pair
  key: (property_identifier) @name.definition.method
  value: [(arrow_function) (function_expression)]) @definition.method

(identifier) @name.reference
(property_identifier) @name.reference
`;
