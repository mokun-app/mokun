/*
- class, interface, enum, trait declarations
- function and method definitions
- namespace declarations
*/
export default `
;; Namespaces
(namespace_definition
  name: (namespace_name) @name.definition.module) @definition.module

;; Classes
(class_declaration
  name: (name) @name.definition.class) @definition.class

;; Interfaces
(interface_declaration
  name: (name) @name.definition.interface) @definition.interface

;; Traits (Interfaces)
(trait_declaration
  name: (name) @name.definition.interface) @definition.interface

;; Enums
(enum_declaration
  name: (name) @name.definition.enum) @definition.enum

;; Functions
(function_definition
  name: (name) @name.definition.function) @definition.function

;; Methods
(method_declaration
  name: (name) @name.definition.method) @definition.method

;; Anonymous functions assigned to variables
(assignment_expression
  left: (variable_name (name) @name.definition.function)
  right: [(anonymous_function_creation_expression) (arrow_function)]) @definition.function

;; References
(name) @name.reference
(variable_name) @name.reference
`;
