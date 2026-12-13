/*
- class, interface, enum, struct, record declarations
- delegate declarations
- method definitions
- namespace declarations
*/
export default `
;; Namespaces
(namespace_declaration
  name: [(identifier) (qualified_name)] @name.definition.module) @definition.module

;; Classes
(class_declaration
  name: (identifier) @name.definition.class) @definition.class

;; Interfaces
(interface_declaration
  name: (identifier) @name.definition.interface) @definition.interface

;; Enums
(enum_declaration
  name: (identifier) @name.definition.enum) @definition.enum

;; Structs (Classes)
(struct_declaration
  name: (identifier) @name.definition.class) @definition.class

;; Delegates (Functions)
(delegate_declaration
  name: (identifier) @name.definition.function) @definition.function

;; Records (Classes)
(record_declaration
  name: (identifier) @name.definition.class) @definition.class

;; Methods
(method_declaration
  name: (identifier) @name.definition.method) @definition.method

;; Lambdas assigned to variables
(variable_declarator
  (identifier) @name.definition.function
  (equals_value_clause (lambda_expression))) @definition.function

;; References
(identifier) @name.reference
`;
