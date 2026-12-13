/*
- function signatures and declarations
- method signatures and definitions
- abstract method signatures
- class declarations (including abstract classes)
- module/namespace declarations
- interface declarations
- enum declarations
- type alias declarations
- variable declarations with arrow functions
*/
export default `
(function_signature
  name: (identifier) @name.definition.function) @definition.function

(function_declaration
  name: (identifier) @name.definition.function) @definition.function

(method_signature
  name: [(property_identifier) (identifier)] @name.definition.method) @definition.method

(method_definition
  name: [(property_identifier) (identifier)] @name.definition.method) @definition.method

(abstract_method_signature
  name: [(property_identifier) (identifier)] @name.definition.method) @definition.method

(abstract_class_declaration
  name: (type_identifier) @name.definition.class) @definition.class

(class_declaration
  name: (type_identifier) @name.definition.class) @definition.class

(module
  name: [(identifier) (string)] @name.definition.module) @definition.module

(interface_declaration
  name: (type_identifier) @name.definition.interface) @definition.interface

(enum_declaration
  name: (identifier) @name.definition.enum) @definition.enum

(type_alias_declaration
  name: (type_identifier) @name.definition.type) @definition.type

;; Variable declarations with arrow functions
(lexical_declaration
  (variable_declarator
    name: (identifier) @name.definition.function
    value: [(arrow_function) (function_expression)])) @definition.function

(variable_declaration
  (variable_declarator
    name: (identifier) @name.definition.function
    value: [(arrow_function) (function_expression)])) @definition.function

;; Object properties with arrow functions
(pair
  key: [(property_identifier) (identifier)] @name.definition.method
  value: [(arrow_function) (function_expression)]) @definition.method
;; Class properties with arrow functions
(public_field_definition
  name: [(property_identifier) (identifier)] @name.definition.method
  value: [(arrow_function) (function_expression)]) @definition.method
;; References
(identifier) @name.reference
(property_identifier) @name.reference
(type_identifier) @name.reference
`;
