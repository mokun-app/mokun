/*
- struct, enum, trait, type declarations
- function and method definitions
- module declarations
*/
export default `
;; Modules
(mod_item
  name: (identifier) @name.definition.module) @definition.module

;; Structs (Classes)
(struct_item
  name: (type_identifier) @name.definition.class) @definition.class

;; Enums (Classes)
(enum_item
  name: (type_identifier) @name.definition.class) @definition.class

;; Traits (Interfaces)
(trait_item
  name: (type_identifier) @name.definition.interface) @definition.interface

;; Type Aliases
(type_item
  name: (type_identifier) @name.definition.type) @definition.type

;; Functions
(function_item
  name: (identifier) @name.definition.function) @definition.function

;; Methods (functions inside impl blocks)
(impl_item
  body: (declaration_list
    (function_item
      name: (identifier) @name.definition.method) @definition.method))

;; Closures assigned to variables
(let_declaration
  pattern: (identifier) @name.definition.function
  value: (closure_expression)) @definition.function

;; Closures in field initializers (dispatch tables)
(field_initializer
  name: (field_identifier) @name.definition.method
  value: (closure_expression)) @definition.method

;; References
(identifier) @name.reference
(type_identifier) @name.reference
(field_identifier) @name.reference
`;
